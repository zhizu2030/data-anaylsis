import { v4 as uuidv4 } from 'uuid'
import path from 'path'
import fs from 'fs/promises'
import * as fsSync from 'fs'
import { createWriteStream, createReadStream } from 'fs'
import { fileURLToPath } from 'url'
import { Transform } from 'stream'
import { pipeline } from 'stream/promises'
import * as readline from 'readline'
import XLSX from 'xlsx'
import ExcelJS from 'exceljs'
import Papa from 'papaparse'
import { getDatabase, saveDatabase } from './database.js'
import iconv from 'iconv-lite'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const UPLOAD_DIR = path.join(__dirname, '../../uploads')
const DATA_DIR = path.join(__dirname, '../../data')

// ─────────────────────────────────────────────
// 配置参数
// ─────────────────────────────────────────────
const CHUNK_SIZE = 10_000
const MAX_PARSE_ROWS = 500_000  // 支持 50 万行
const PREVIEW_ROWS = 100
const WRITE_BATCH_SIZE = 5_000  // 每 5000 行写入一次磁盘
const YIELD_EVERY = 2000  // 每处理 2000 行让出事件循环

// 确保目录存在
try { fsSync.accessSync(UPLOAD_DIR) } catch { fsSync.mkdirSync(UPLOAD_DIR, { recursive: true }) }
try { fsSync.accessSync(DATA_DIR) } catch { fsSync.mkdirSync(DATA_DIR, { recursive: true }) }

export interface ParsedFile {
  fileId: string
  filename: string
  size: number
  rowCount: number
  columns: string[]
  dataFile?: string
  dataFormat: 'json' | 'jsonl'
  previewData: Record<string, unknown>[]
  taskId?: string
  createdAt?: string
}

export interface FileDataChunk {
  data: Record<string, unknown>[]
  totalRows: number
  hasMore: boolean
}

interface ParseStatus {
  fileId: string
  filename: string
  size: number
  status: 'pending' | 'parsing' | 'done' | 'error'
  rowCount: number
  columns: string[]
  dataFile?: string
  dataFormat: 'json' | 'jsonl'
  previewData: Record<string, unknown>[]
  error?: string
  taskId?: string
}

const parseStatusMap: Map<string, ParseStatus> = new Map()

export function getParseStatus(fileId: string): ParseStatus | undefined {
  return parseStatusMap.get(fileId)
}

export function createUploadEntry(
  filePath: string,
  originalFilename: string,
  size: number,
  taskId: string
): string {
  const fileId = uuidv4()
  const status: ParseStatus = {
    fileId,
    filename: originalFilename,
    size,
    status: 'pending',
    rowCount: 0,
    columns: [],
    dataFormat: 'jsonl',
    previewData: [],
    taskId
  }
  parseStatusMap.set(fileId, status)
  return fileId
}

// ─────────────────────────────────────────────
// 异步文件解析（核心入口）
// ─────────────────────────────────────────────
export async function parseFileAsync(
  fileId: string,
  filePath: string,
  originalFilename: string
): Promise<void> {
  const status = parseStatusMap.get(fileId)
  if (!status) return

  status.status = 'parsing'

  try {
    const ext = path.extname(originalFilename).toLowerCase()
    const dataFilePath = path.join(DATA_DIR, `${fileId}.jsonl`)

    console.log('[DEBUG] Async parse started:', {
      fileId, filePath, originalFilename, ext,
      sizeMB: (status.size / 1024 / 1024).toFixed(2)
    })

    const t0 = Date.now()

    let columns: string[] = []
    let totalRows = 0
    const previewData: Record<string, unknown>[] = []

    if (ext === '.csv') {
      const result = await parseCSVStreaming(filePath, dataFilePath, PREVIEW_ROWS, MAX_PARSE_ROWS)
      columns = result.columns
      totalRows = result.rowCount
      previewData.push(...result.previewData)
      console.log('[DEBUG] CSV streaming parse:', { rows: totalRows, columns: columns.length, elapsed: ((Date.now() - t0) / 1000).toFixed(1) + 's' })

    } else if (ext === '.xlsx' || ext === '.xls' || ext === '.numbers') {
      const result = await parseExcelStreaming(filePath, dataFilePath, PREVIEW_ROWS, MAX_PARSE_ROWS, ext)
      columns = result.columns
      totalRows = result.rowCount
      previewData.push(...result.previewData)
      console.log('[DEBUG] Excel/Numbers streaming parse:', { rows: totalRows, columns: columns.length, elapsed: ((Date.now() - t0) / 1000).toFixed(1) + 's' })

    } else {
      throw new Error(`不支持的文件格式: ${ext}`)
    }

    // 写入数据库
    const db = getDatabase()
    if (db) {
      try {
        db.run('BEGIN TRANSACTION')
        db.run(
          `INSERT INTO files (file_id, filename, size, row_count, columns, data_file, task_id) VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [fileId, originalFilename, status.size, totalRows, JSON.stringify(columns), dataFilePath, status.taskId || '']
        )
        db.run('COMMIT')
        saveDatabase()
        // 清理超过5个的历史文件
        cleanupOldFiles()
      } catch (dbError) {
        console.error('[ERROR] Database save failed:', dbError)
        db.run('ROLLBACK')
        throw dbError
      }
    }

    status.status = 'done'
    status.rowCount = totalRows
    status.columns = columns
    status.dataFile = dataFilePath
    status.dataFormat = 'jsonl'
    status.previewData = previewData

    console.log('[DEBUG] Async parse completed:', {
      fileId, rows: totalRows, columns: columns.length,
      totalElapsed: ((Date.now() - t0) / 1000).toFixed(1) + 's'
    })

  } catch (error) {
    console.error('[ERROR] Async parse failed:', { fileId, error })
    status.status = 'error'
    status.error = error instanceof Error ? error.message : '未知错误'
  } finally {
    try {
      await fs.unlink(filePath)
      console.log('[DEBUG] Cleaned up uploaded file:', filePath)
    } catch (err) {
      console.error('[ERROR] Failed to clean up uploaded file:', err)
    }
  }
}

// ─────────────────────────────────────────────
// 同步解析（小文件）
// ─────────────────────────────────────────────
export async function parseFile(
  filePath: string,
  originalFilename: string
): Promise<ParsedFile> {
  const fileId = uuidv4()
  const ext = path.extname(originalFilename).toLowerCase()

  const stats = await fs.stat(filePath)
  const size = stats.size

  const dataFilePath = path.join(DATA_DIR, `${fileId}.jsonl`)

  console.log('[DEBUG] Parsing file:', {
    filePath, originalFilename, ext,
    sizeMB: (size / 1024 / 1024).toFixed(2)
  })

  let columns: string[] = []
  let totalRows = 0
  const previewData: Record<string, unknown>[] = []

  if (ext === '.csv') {
    const result = await parseCSVStreaming(filePath, dataFilePath, PREVIEW_ROWS, MAX_PARSE_ROWS)
    columns = result.columns
    totalRows = result.rowCount
    previewData.push(...result.previewData)
    console.log('[DEBUG] CSV parsed:', { rows: totalRows, columns: columns.length })

  } else if (ext === '.xlsx' || ext === '.xls' || ext === '.numbers') {
    const result = await parseExcelStreaming(filePath, dataFilePath, PREVIEW_ROWS, MAX_PARSE_ROWS, ext)
    columns = result.columns
    totalRows = result.rowCount
    previewData.push(...result.previewData)
    console.log('[DEBUG] Excel parsed:', { rows: totalRows, columns: columns.length })

  } else {
    throw new Error(`不支持的文件格式: ${ext}`)
  }

  // 写入数据库
  const db = getDatabase()
  if (db) {
    try {
      db.run('BEGIN TRANSACTION')
      db.run(
        `INSERT INTO files (file_id, filename, size, row_count, columns, data_file) VALUES (?, ?, ?, ?, ?, ?)`,
        [fileId, originalFilename, size, totalRows, JSON.stringify(columns), dataFilePath]
      )
      db.run('COMMIT')
      saveDatabase()
    } catch (dbError) {
      console.error('[ERROR] Database save failed:', dbError)
      db.run('ROLLBACK')
      throw dbError
    }
  }

  return {
    fileId,
    filename: originalFilename,
    size,
    rowCount: totalRows,
    columns,
    dataFile: dataFilePath,
    dataFormat: 'jsonl',
    previewData
  }
}

// ─────────────────────────────────────────────
// 方法1：CSV 流式读取 + 分步写入 JSONL
// 等价于 Python: pandas.read_csv(chunksize=...)
// ─────────────────────────────────────────────
interface ParseResult {
  columns: string[]
  rowCount: number
  previewData: Record<string, unknown>[]
}

// ─────────────────────────────────────────────
// CSV 编码自动检测与解码（新版：表头字段名优先 + 常用字密度双验证）
// 根因分析：
//   很多 GBK 文件被当成 UTF-8 时，不会产生 U+FFFD 替换字符，而是产生看起来
//   像"中文"的乱码字符（恰好落在 \u4e00-\u9fa5 范围）。之前的策略对这类
//   文件失效。
//
// 核心改进：
//   1. 【首行表头字段名对比】CSV 第一行是字段名，对比哪组编码能识别更多
//      已知中文列名（姓名/手机号/邮箱/省/市/区/医院/公司…）
//   2. 【常用字密度】真实中文文本会出现大量高频常用字（的、是、人、在…），
//      乱码文本则集中出现在 Unicode 冷门区域
//   3. 【文件名启发】文件名本身包含中文 → 提高 GBK 类的先验概率
// ─────────────────────────────────────────────

// 【信号 1】CSV 常见中文表头字段名（首行对比时使用，最精准的信号）
const CSV_HEADER_FIELDS = [
  // 个人信息列（最常见）
  '姓名', '名字', '手机号', '电话', '手机', '邮箱', 'Email', 'email',
  '身份证', '性别', '年龄', '性别',
  // 地理信息列
  '省', '市', '区', '县', '省份', '城市', '地区', '地址', '邮编',
  '国家', '乡镇', '街道', '小区',
  // 医院/单位相关（"会员公司名称补齐"这类文件大量出现）
  '医院', '单位', '公司', '有限公司', '集团', '股份', '分公司',
  '学校', '学院', '机构', '科室', '部门',
  // 会员/用户/订单
  '会员', '用户', '客户', '订单', '线索', '账号',
  // 通用业务字段
  '日期', '时间', '创建时间', '更新时间', '金额', '数量', '状态',
  '备注', '描述', '名称', '编号', 'ID', '序号', '类型', '级别',
  '统计', '总计', '合计', '渠道', '标签', '联系人', '负责人',
  '数据', '名称', '备注', '职称', '岗位'
]

// 【信号 2】中文最常用字（GB2312 一级字/常用字高频区）
// 乱码文本中不会出现这些字，而真实中文文本会密集出现
const CHINESE_COMMON_CHARS = [
  '的', '是', '在', '不', '了', '有', '人', '中', '大', '一',
  '上', '个', '我', '们', '以', '到', '他', '时', '说', '就',
  '和', '要', '出', '会', '也', '能', '可', '这', '对', '生',
  '等', '你', '来', '用', '国', '地', '为', '子', '而', '过',
  '家', '学', '只', '去', '着', '之', '成', '好', '还', '年',
  '那', '得', '与', '想', '她', '他', '从', '看', '被', '天',
  '时', '但', '没', '然', '走', '比', '如', '此', '及', '其'
]

// 【信号 3】乱码字符高频区（GBK 被当成 UTF-8 时常出现的 Unicode 区段）
// 这些区段虽然落在 CJK 区，但多是极生僻字，真实文本中几乎不会出现
const GARBLE_CODE_BLOCKS = [
  /[\u9500-\u9fa5]/g,   // CJK 尾部区域（极生僻字 + 老简体字）
  /[\u3000-\u4dbf]/g,   // CJK 扩展A区 + 符号区
  /[\u{F900}-\u{FAFF}]/gu, // CJK 兼容区（可能出现乱码映射）
  /[\u{20000}-\u{2A6DF}]/gu // CJK 扩展B区（乱码最爱去的区域）
]

/** 采样多个文件位置（64KB 每段，共 5 段） */
function sampleBufferMultiPoint(buffer: Buffer, bytesPerPoint: number = 65_536): Buffer[] {
  const totalSize = buffer.length
  if (totalSize <= bytesPerPoint) return [buffer]

  const points = [
    0,
    Math.floor(totalSize * 0.25),
    Math.floor(totalSize * 0.5),
    Math.floor(totalSize * 0.75),
    totalSize - bytesPerPoint
  ]

  const samples: Buffer[] = []
  for (const p of points) {
    const start = Math.max(0, Math.min(p, totalSize - bytesPerPoint))
    const end = Math.min(start + bytesPerPoint, totalSize)
    if (end > start) samples.push(buffer.subarray(start, end))
  }
  return samples
}

/**
 * 提取 CSV 第一行（作为表头候选）
 * 扫描到第一个换行符为止（\n 或 \r）
 */
function extractFirstLine(buffer: Buffer): Buffer {
  let end = buffer.length
  for (let i = 0; i < buffer.length && i < 65_536; i++) {
    if (buffer[i] === 0x0A || buffer[i] === 0x0D) { end = i; break }
  }
  return buffer.subarray(0, end)
}

/** 评估一段文本的"中文合理性"得分（越高越像真实中文，越低越可能是乱码） */
function scoreChineseText(text: string): {
  headerFields: number
  commonChars: number
  garbleChars: number
  ffdCount: number
  totalChinese: number
  finalScore: number
} {
  let headerFields = 0
  let commonChars = 0
  let garbleChars = 0
  let ffdCount = 0

  // 表头字段命中（CSV 首行/文本中是否包含已知中文列名）
  for (const field of CSV_HEADER_FIELDS) {
    if (text.includes(field)) headerFields++
  }

  // 常用字命中
  for (const ch of CHINESE_COMMON_CHARS) {
    if (text.includes(ch)) commonChars++
  }

  // 乱码区字符计数
  for (const re of GARBLE_CODE_BLOCKS) {
    const matches = text.match(re)
    if (matches) garbleChars += matches.length
  }

  // U+FFFD 计数
  const ffdMatches = text.match(/\uFFFD/g)
  ffdCount = ffdMatches ? ffdMatches.length : 0

  // 总中文字符数（落在 CJK 主区）
  const cjkMatches = text.match(/[\u4e00-\u9fa5]/g)
  const totalChinese = cjkMatches ? cjkMatches.length : 0

  // 综合评分：表头字段(×200) + 常用字(×5) + 普通中文(×1) - 乱码区(×5) - U+FFFD(×50)
  const finalScore = headerFields * 200 + commonChars * 5 + totalChinese - garbleChars * 5 - ffdCount * 50

  return { headerFields, commonChars, garbleChars, ffdCount, totalChinese, finalScore }
}

/**
 * 主函数：检测 CSV 编码并解码全文
 */
function detectAndDecodeCSV(buffer: Buffer): { content: string; encoding: string } {
  // —— 防线 1：BOM 检测（utf-8-sig）——
  if (buffer.length >= 3 && buffer[0] === 0xEF && buffer[1] === 0xBB && buffer[2] === 0xBF) {
    return { content: buffer.toString('utf-8', 3), encoding: 'utf-8-sig' }
  }

  // —— 防线 2：纯 ASCII 检测（多点）——
  let hasHighByte = false
  const fastCheck = buffer.length < 65_536 ? buffer : buffer.subarray(0, 65_536)
  for (let i = 0; i < fastCheck.length; i++) {
    if (fastCheck[i] > 0x80) { hasHighByte = true; break }
  }
  if (!hasHighByte) {
    return { content: buffer.toString('utf-8'), encoding: 'ascii' }
  }

  // —— 防线 3a：CSV 首行表头字段名对比（最强信号）——
  const firstLineBuffer = extractFirstLine(buffer)
  const utf8FirstLine = firstLineBuffer.toString('utf-8')
  const gbkFirstLine = iconv.decode(firstLineBuffer, 'gbk') as string
  const gb18030FirstLine = iconv.decode(firstLineBuffer, 'gb18030') as string

  const utf8HeaderScore = scoreChineseText(utf8FirstLine)
  const gbkHeaderScore = scoreChineseText(gbkFirstLine)
  const gb18030HeaderScore = scoreChineseText(gb18030FirstLine)

  // —— 防线 3b：全文样本对比（多点扫描，确保覆盖中文密集区）——
  const samples = sampleBufferMultiPoint(buffer, 65_536)

  // 累积全文样本的综合评分
  const utf8Full = { headerFields: 0, commonChars: 0, garbleChars: 0, ffdCount: 0, totalChinese: 0 }
  const gbkFull = { headerFields: 0, commonChars: 0, garbleChars: 0, ffdCount: 0, totalChinese: 0 }
  const gb18030Full = { headerFields: 0, commonChars: 0, garbleChars: 0, ffdCount: 0, totalChinese: 0 }

  for (const sample of samples) {
    const utf8Sample = sample.toString('utf-8')
    const gbkSample = iconv.decode(sample, 'gbk') as string
    const gb18030Sample = iconv.decode(sample, 'gb18030') as string

    const utf8Score = scoreChineseText(utf8Sample)
    const gbkScore = scoreChineseText(gbkSample)
    const gb18030Score = scoreChineseText(gb18030Sample)

    utf8Full.headerFields += utf8Score.headerFields
    utf8Full.commonChars += utf8Score.commonChars
    utf8Full.garbleChars += utf8Score.garbleChars
    utf8Full.ffdCount += utf8Score.ffdCount
    utf8Full.totalChinese += utf8Score.totalChinese

    gbkFull.headerFields += gbkScore.headerFields
    gbkFull.commonChars += gbkScore.commonChars
    gbkFull.garbleChars += gbkScore.garbleChars
    gbkFull.ffdCount += gbkScore.ffdCount
    gbkFull.totalChinese += gbkScore.totalChinese

    gb18030Full.headerFields += gb18030Score.headerFields
    gb18030Full.commonChars += gb18030Score.commonChars
    gb18030Full.garbleChars += gb18030Score.garbleChars
    gb18030Full.ffdCount += gb18030Score.ffdCount
    gb18030Full.totalChinese += gb18030Score.totalChinese
  }

  // —— 综合决策：表头得分 + 全文样本得分 ——
  // 权重：表头 × 3（最精准） + 全文 × 1
  const utf8Combined = utf8HeaderScore.finalScore * 3 +
    (utf8Full.headerFields * 100 + utf8Full.commonChars * 5 + utf8Full.totalChinese - utf8Full.garbleChars * 5 - utf8Full.ffdCount * 50)
  const gbkCombined = gbkHeaderScore.finalScore * 3 +
    (gbkFull.headerFields * 100 + gbkFull.commonChars * 5 + gbkFull.totalChinese - gbkFull.garbleChars * 5 - gbkFull.ffdCount * 50)
  const gb18030Combined = gb18030HeaderScore.finalScore * 3 +
    (gb18030Full.headerFields * 100 + gb18030Full.commonChars * 5 + gb18030Full.totalChinese - gb18030Full.garbleChars * 5 - gb18030Full.ffdCount * 50)

  let chosen: 'utf-8' | 'gbk' | 'gb18030' = 'utf-8'
  let reason = 'default-utf8'

  // 在 GBK/GB18030 中选更优者
  let bestGbkLikeEncoding: 'gbk' | 'gb18030' = gb18030Combined >= gbkCombined ? 'gb18030' : 'gbk'
  let bestGbkLikeScore = Math.max(gbkCombined, gb18030Combined)

  // —— 决策条件（按优先级）——
  // ① 首行表头 UTF-8 关键字段命中为 0，但 GBK 类 ≥ 2 → 几乎可以确定是 GBK
  if (utf8HeaderScore.headerFields === 0 && Math.max(gbkHeaderScore.headerFields, gb18030HeaderScore.headerFields) >= 2) {
    chosen = bestGbkLikeEncoding
    reason = `header: utf8=0 gbk=${Math.max(gbkHeaderScore.headerFields, gb18030HeaderScore.headerFields)}`
  }
  // ② UTF-8 解码有 U+FFFD 替换字符 → 选 GBK 类
  else if ((utf8HeaderScore.ffdCount + utf8Full.ffdCount) > 0 && utf8HeaderScore.ffdCount > Math.max(gbkHeaderScore.ffdCount, gb18030HeaderScore.ffdCount)) {
    chosen = bestGbkLikeEncoding
    reason = `utf8-has-ffd=${utf8HeaderScore.ffdCount + utf8Full.ffdCount}`
  }
  // ③ 综合分 GBK 类 > UTF-8（表头+全文加权对比）
  else if (bestGbkLikeScore > utf8Combined && bestGbkLikeScore > 200) {
    chosen = bestGbkLikeEncoding
    reason = `gbkScore=${bestGbkLikeScore} > utf8Score=${utf8Combined}`
  }
  // ④ GBK 类表头字段明显更多（> UTF-8 × 1.5 或 ≥ UTF-8 + 5）
  else if (Math.max(gbkHeaderScore.headerFields, gb18030HeaderScore.headerFields) >= utf8HeaderScore.headerFields + 5
           && Math.max(gbkHeaderScore.headerFields, gb18030HeaderScore.headerFields) >= 3) {
    chosen = bestGbkLikeEncoding
    reason = `header-gap: utf8=${utf8HeaderScore.headerFields} gbk=${Math.max(gbkHeaderScore.headerFields, gb18030HeaderScore.headerFields)}`
  }
  // ⑤ GBK 类常用字密度明显高于 UTF-8（且 GBK 类常用字 ≥ 10）
  else if (Math.max(gbkFull.commonChars, gb18030Full.commonChars) >= utf8Full.commonChars * 1.3
           && Math.max(gbkFull.commonChars, gb18030Full.commonChars) >= 10) {
    chosen = bestGbkLikeEncoding
    reason = `common-chars: utf8=${utf8Full.commonChars} gbk=${Math.max(gbkFull.commonChars, gb18030Full.commonChars)}`
  }
  // ⑥ UTF-8 乱码区字符显著高于 GBK（UTF-8 乱码区字符 / GBK 乱码区字符 > 3）
  else if (utf8Full.garbleChars > Math.max(gbkFull.garbleChars, gb18030Full.garbleChars) * 3 && utf8Full.garbleChars > 100) {
    chosen = bestGbkLikeEncoding
    reason = `utf8-garble(${utf8Full.garbleChars}) >> gbk-garble(${Math.max(gbkFull.garbleChars, gb18030Full.garbleChars)})`
  }

  console.log('[DEBUG] CSV encoding detection v3:', {
    chosen,
    reason,
    headerFields: {
      utf8: utf8HeaderScore.headerFields,
      gbk: gbkHeaderScore.headerFields,
      gb18030: gb18030HeaderScore.headerFields
    },
    commonChars: {
      utf8: utf8Full.commonChars,
      gbk: gbkFull.commonChars,
      gb18030: gb18030Full.commonChars
    },
    garbleChars: {
      utf8: utf8Full.garbleChars,
      gbk: gbkFull.garbleChars,
      gb18030: gb18030Full.garbleChars
    },
    ffdCount: {
      utf8: utf8HeaderScore.ffdCount + utf8Full.ffdCount,
      gbk: gbkHeaderScore.ffdCount + gbkFull.ffdCount,
      gb18030: gb18030HeaderScore.ffdCount + gb18030Full.ffdCount
    },
    combinedScore: { utf8: utf8Combined, gbk: gbkCombined, gb18030: gb18030Combined }
  })

  // —— 最终解码 ——
  if (chosen === 'gbk') {
    return { content: iconv.decode(buffer, 'gbk') as string, encoding: 'gbk' }
  } else if (chosen === 'gb18030') {
    return { content: iconv.decode(buffer, 'gb18030') as string, encoding: 'gb18030' }
  } else {
    return { content: buffer.toString('utf-8'), encoding: 'utf-8' }
  }
}

// ─────────────────────────────────────────────
// 智能表头行检测
// 扫描前 N 行，评分判断哪一行最可能是真正的表头
// 解决问题：首行为空/分类标签/合并单元格，真正表头在第二行或更后面
// ─────────────────────────────────────────────

/**
 * 评估一行数据是否像表头行
 * 返回分数，越高越可能是表头
 */
function scoreHeaderRow(cells: string[]): number {
  let score = 0
  let nonEmpty = 0
  const seenValues = new Set<string>()

  for (const cell of cells) {
    const trimmed = (cell ?? '').trim()
    if (!trimmed) continue
    nonEmpty++

    // 已知表头字段命中（最强信号）
    for (const field of CSV_HEADER_FIELDS) {
      if (trimmed.includes(field)) {
        score += 50
        break
      }
    }

    // 短文本加分（表头通常 1-20 字符）
    if (trimmed.length >= 1 && trimmed.length <= 20) {
      score += 5
    }

    // 纯数字减分（表头很少是纯数字）
    if (/^\d+$/.test(trimmed)) {
      score -= 5
    }

    // 非常长的文本减分（数据行特征）
    if (trimmed.length > 50) {
      score -= 10
    }

    // 去重性检查（表头通常不重复）
    if (seenValues.has(trimmed)) {
      score -= 5
    }
    seenValues.add(trimmed)
  }

  // 非空率加分（表头行通常大部分非空）
  const ratio = cells.length > 0 ? nonEmpty / cells.length : 0
  score += ratio * 100

  return score
}

/**
 * 检测哪一行是真正的表头行
 * @param content CSV 文本内容
 * @param maxRows 最多检查前几行
 * @returns 表头行的索引（0-based）
 */
function detectHeaderRowIndex(content: string, maxRows = 5): number {
  // 用 Papa.parse 预览前几行（正确处理引号包裹的字段和分隔符）
  // 注意：必须使用 skipEmptyLines: false，否则空行会被跳过，导致行索引与实际内容不对应
  const preview = Papa.parse(content, {
    header: false,
    preview: maxRows,
    skipEmptyLines: false
  })

  const rows = preview.data as string[][]
  if (rows.length === 0) return 0
  if (rows.length === 1) return 0

  // 对每行评分
  const scores = rows.map(row => scoreHeaderRow(row))

  // 找到得分最高的行
  let bestRow = 0
  let bestScore = scores[0]
  for (let i = 1; i < scores.length; i++) {
    if (scores[i] > bestScore) {
      bestScore = scores[i]
      bestRow = i
    }
  }

  console.log('[DEBUG] detectHeaderRowIndex:', {
    rowsChecked: rows.length,
    scores: scores.map((s, i) => ({ row: i, score: s, preview: (rows[i] || []).slice(0, 5).join('|') })),
    bestRow,
    bestScore
  })

  return bestRow
}

/**
 * 从内容中跳过前 N 行，返回剩余内容
 */
function skipLines(content: string, linesToSkip: number): string {
  if (linesToSkip <= 0) return content

  let newlineCount = 0
  let sliceIndex = 0
  for (let i = 0; i < content.length; i++) {
    if (content[i] === '\n') {
      newlineCount++
      if (newlineCount === linesToSkip) {
        sliceIndex = i + 1
        break
      }
    }
  }

  if (sliceIndex > 0) {
    return content.substring(sliceIndex)
  }

  return content
}

async function parseCSVStreaming(
  inputPath: string,
  outputPath: string,
  previewRows: number,
  maxRows: number
): Promise<ParseResult> {
  console.log('[DEBUG] parseCSVStreaming: starting')
  const t0 = Date.now()

  // 步骤 1：二进制读取原始文件
  const rawBuffer = await fs.readFile(inputPath)

  // 步骤 2：调用防乱码函数检测并解码
  const { content, encoding } = detectAndDecodeCSV(rawBuffer)
  console.log('[DEBUG] parseCSVStreaming: using encoding =', encoding, 'content length =', content.length)

  // 步骤 3：智能检测表头行（支持首行为空/分类标签等场景）
  const headerRowIndex = detectHeaderRowIndex(content)
  let parseContent = content
  if (headerRowIndex > 0) {
    console.log('[DEBUG] parseCSVStreaming: skipping first', headerRowIndex, 'row(s), using row', headerRowIndex, 'as header')
    parseContent = skipLines(content, headerRowIndex)
  }

  // 步骤 4：使用 Papa.parse 解析（始终 header:true，已跳过非表头行）
  const columns: string[] = []
  let totalRows = 0
  const previewData: Record<string, unknown>[] = []
  let writeBuffer: string[] = []

  return new Promise<ParseResult>((resolve, reject) => {
    const writeStream = createWriteStream(outputPath, { encoding: 'utf-8' })
    writeStream.on('error', (err) => reject(err))

    let processedCount = 0

    Papa.parse(parseContent, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (h) => h.trim(),
      dynamicTyping: false,

      step: (results, parser) => {
        if (!results.data || Object.keys(results.data).length === 0) return

        if (columns.length === 0) {
          columns.push(...Object.keys(results.data))
        }

        totalRows++
        processedCount++

        if (totalRows <= previewRows) {
          previewData.push(results.data)
        }

        writeBuffer.push(JSON.stringify(results.data))

        // 批量写入磁盘
        if (writeBuffer.length >= WRITE_BATCH_SIZE) {
          const batch = writeBuffer.join('\n') + '\n'
          writeStream.write(batch)
          writeBuffer = []
        }

        if (totalRows >= maxRows) {
          parser.abort()
        }

        // 定期让出事件循环
        if (processedCount % YIELD_EVERY === 0) {
          parser.pause()
          setImmediate(() => parser.resume())
        }
      },

      complete: () => {
        // 写入剩余数据
        if (writeBuffer.length > 0) {
          writeStream.write(writeBuffer.join('\n') + '\n')
          writeBuffer = []
        }
        writeStream.end(() => {
          const elapsed = ((Date.now() - t0) / 1000).toFixed(1)
          console.log('[DEBUG] parseCSVStreaming: complete', {
            rows: totalRows, columns: columns.length, elapsed: elapsed + 's',
            headerRowIndex
          })
          resolve({ columns, rowCount: totalRows, previewData })
        })
      },

      error: (err) => {
        console.error('[ERROR] parseCSVStreaming:', err)
        writeStream.destroy()
        reject(err)
      }
    })
  })
}

// ─────────────────────────────────────────────
// 方法2：Excel 流式读取（使用 exceljs）
// 等价于 Python: openpyxl.read_only=True 流式读取
// 对于 xlsx 文件：逐行读取，不加载整个工作表到内存
// ─────────────────────────────────────────────
async function parseExcelStreaming(
  inputPath: string,
  outputPath: string,
  previewRows: number,
  maxRows: number,
  ext = '.xlsx'
): Promise<ParseResult> {
  console.log('[DEBUG] parseExcelStreaming: starting')
  const t0 = Date.now()

  // 策略选择：小文件用 xlsx 快速解析，大文件用 exceljs 流式解析
  // 注意：.numbers 文件本质是 ZIP，xlsx 库可以直接读取
  const stats = fsSync.statSync(inputPath)
  const sizeMB = stats.size / 1024 / 1024
  const LARGE_FILE_THRESHOLD = 10  // 超过 10MB 用 exceljs

  console.log('[DEBUG] parseExcelStreaming: file size =', sizeMB.toFixed(2), 'MB, ext =', ext)

  // numbers 文件统一用 xlsx 库（因为 exceljs 不原生支持 numbers 格式）
  if (ext === '.numbers' || sizeMB < LARGE_FILE_THRESHOLD) {
    // 小文件：使用 xlsx 快速解析
    // 但仍然分块写入以避免一次性写大文件
    return parseExcelWithXlsxChunked(inputPath, outputPath, previewRows, maxRows)
  } else {
    // 大文件：使用 exceljs 流式读取（内存更省）
    return parseExcelWithExcelJs(inputPath, outputPath, previewRows, maxRows)
  }
}

/**
 * 将 ExcelJS 行转换为字符串数组，用于评分
 */
function excelJsRowToCellStrings(row: ExcelJS.Row): string[] {
  const cells: string[] = []
  row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
    let value = cell.value
    if (value && typeof value === 'object') {
      if ('result' in value) value = value.result
      else if ('text' in value) value = value.text
      else if ('formula' in value) value = value.result ?? value.formula
      else if ('error' in value) value = ''
      else if (value instanceof Date) value = value.toISOString()
      else value = String(value)
    }
    cells[colNumber - 1] = String(value ?? '').trim()
  })
  return cells
}

// 大文件策略：exceljs 流式逐行读取
async function parseExcelWithExcelJs(
  inputPath: string,
  outputPath: string,
  previewRows: number,
  maxRows: number
): Promise<ParseResult> {
  console.log('[DEBUG] parseExcelWithExcelJs: using exceljs streaming')
  const t0 = Date.now()

  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.readFile(inputPath)

  const worksheet = workbook.worksheets[0]
  const columns: string[] = []
  const previewData: Record<string, unknown>[] = []
  let totalRows = 0
  let writeBuffer: string[] = []
  let isHeaderSet = false

  const writeStream = createWriteStream(outputPath, { encoding: 'utf-8' })

  // === 第一阶段：扫描前 5 行，智能评分确定表头行 ===
  const MAX_SCAN_ROWS = 5
  const previewRowsList: { rowNumber: number; cells: string[] }[] = []

  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    if (rowNumber > MAX_SCAN_ROWS) return false // 终止遍历
    previewRowsList.push({
      rowNumber,
      cells: excelJsRowToCellStrings(row)
    })
    return
  })

  let headerRowNumber = 1
  if (previewRowsList.length > 1) {
    // 对前 5 行进行评分
    const scores = previewRowsList.map(r => scoreHeaderRow(r.cells))
    let bestIdx = 0
    let bestScore = scores[0]
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > bestScore) {
        bestScore = scores[i]
        bestIdx = i
      }
    }
    headerRowNumber = previewRowsList[bestIdx].rowNumber

    console.log('[DEBUG] parseExcelWithExcelJs: smart header detection', {
      scores: scores.map((s, i) => ({
        rowNumber: previewRowsList[i].rowNumber,
        score: s,
        preview: previewRowsList[i].cells.slice(0, 5).join('|')
      })),
      headerRowNumber
    })
  }

  // === 第二阶段：逐行处理，跳过表头之前的行，写入数据 ===
  worksheet.eachRow({ includeEmpty: false }, (row, rowNumber) => {
    // 跳过表头之前的行
    if (rowNumber < headerRowNumber) return

    if (!isHeaderSet) {
      // 当前是表头行
      row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
        let value = cell.value
        if (value && typeof value === 'object') {
          if ('result' in value) value = value.result
          else if ('text' in value) value = value.text
          else if ('formula' in value) value = value.result ?? value.formula
          else if ('error' in value) value = ''
          else if (value instanceof Date) value = value.toISOString()
          else value = String(value)
        }
        columns[colNumber - 1] = String(value ?? '').trim() || `Column_${colNumber}`
      })
      isHeaderSet = true
      console.log('[DEBUG] parseExcelWithExcelJs: header set at row', rowNumber)
      return
    }

    // 到达最大行数时停止
    if (totalRows >= maxRows) {
      return
    }

    // 数据行
    const rowData: Record<string, unknown> = {}
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const colName = columns[colNumber - 1] || `Column_${colNumber}`
      let value = cell.value

      // 处理 Excel 特殊值类型
      if (value && typeof value === 'object') {
        if ('result' in value) value = value.result
        else if ('text' in value) value = value.text
        else if ('formula' in value) value = value.result ?? value.formula
        else if ('error' in value) value = null
        else if (value instanceof Date) {
          // ISO 格式日期
          value = value.toISOString()
        } else {
          value = String(value)
        }
      }

      // 空字符串也设为 null
      if (value === '' || value === undefined) value = null

      rowData[colName] = value
    })

    totalRows++

    if (totalRows <= previewRows) {
      previewData.push(rowData)
    }

    writeBuffer.push(JSON.stringify(rowData))

    // 批量写入
    if (writeBuffer.length >= WRITE_BATCH_SIZE) {
      const batch = writeBuffer.join('\n') + '\n'
      writeStream.write(batch)
      writeBuffer = []
    }

    // 定期让出事件循环 + 输出进度
    if (totalRows % YIELD_EVERY === 0) {
      console.log('[DEBUG] parseExcelWithExcelJs: processed', totalRows.toLocaleString(), 'rows')
    }
  })

  // 写入剩余数据
  if (writeBuffer.length > 0) {
    writeStream.write(writeBuffer.join('\n') + '\n')
    writeBuffer = []
  }

  await new Promise<void>((resolve) => writeStream.end(() => resolve()))

  console.log('[DEBUG] parseExcelWithExcelJs: complete', {
    rows: totalRows, columns: columns.length,
    elapsed: ((Date.now() - t0) / 1000).toFixed(1) + 's'
  })

  return { columns, rowCount: totalRows, previewData }
}

// 小文件策略：使用 xlsx，但分块写入（避免一次性写入大 JSON 字符串）
async function parseExcelWithXlsxChunked(
  inputPath: string,
  outputPath: string,
  previewRows: number,
  maxRows: number
): Promise<ParseResult> {
  console.log('[DEBUG] parseExcelWithXlsxChunked: using xlsx with chunked write')
  const t0 = Date.now()

  const workbook = XLSX.readFile(inputPath, {
    cellStyles: false,
    cellHTML: false,
    cellDates: true,
    cellFormula: false
  })

  const sheetName = workbook.SheetNames[0]
  const worksheet = workbook.Sheets[sheetName]

  // 先读取无表头模式的数据（数组形式），用于智能评分检测表头
  const rawData: unknown[][] = XLSX.utils.sheet_to_json(worksheet, {
    defval: null,
    raw: true,
    dateNF: 'yyyy-mm-dd',
    header: 1  // 无表头模式，返回二维数组
  }) as unknown[][]

  // === 智能表头检测：扫描前 5 行，评分确定最佳表头行 ===
  let headerRowIndex = 0

  if (rawData.length > 1) {
    const MAX_SCAN = Math.min(5, rawData.length)
    const scanRows = rawData.slice(0, MAX_SCAN).map(row =>
      (row || []).map(cell => String(cell ?? '').trim())
    )
    const scores = scanRows.map(row => scoreHeaderRow(row))

    let bestIdx = 0
    let bestScore = scores[0]
    for (let i = 1; i < scores.length; i++) {
      if (scores[i] > bestScore) {
        bestScore = scores[i]
        bestIdx = i
      }
    }
    headerRowIndex = bestIdx

    console.log('[DEBUG] parseExcelWithXlsxChunked: smart header detection', {
      rowsChecked: scanRows.length,
      scores: scores.map((s, i) => ({
        row: i,
        score: s,
        preview: scanRows[i].slice(0, 5).join('|')
      })),
      headerRowIndex
    })
  }

  // 提取表头行
  const headerRow = rawData[headerRowIndex] || []
  const columns: string[] = []
  for (let i = 0; i < headerRow.length; i++) {
    columns[i] = String(headerRow[i] ?? '').trim() || `Column_${i + 1}`
  }

  // 提取数据行（跳过表头行及之前的行）
  const dataRows = rawData.slice(headerRowIndex + 1)
  
  // 转换为对象数组
  const allData: Record<string, unknown>[] = dataRows.map((row) => {
    const obj: Record<string, unknown> = {}
    const rowArray = row as unknown[]
    for (let i = 0; i < columns.length; i++) {
      obj[columns[i]] = rowArray[i] ?? null
    }
    return obj
  })

  // 限制最大行数
  const limitedData = allData.slice(0, maxRows)
  const previewData = limitedData.slice(0, previewRows)

  // 分块写入 JSONL
  const writeStream = createWriteStream(outputPath, { encoding: 'utf-8' })
  for (let i = 0; i < limitedData.length; i += WRITE_BATCH_SIZE) {
    const chunk = limitedData.slice(i, i + WRITE_BATCH_SIZE)
    const batch = chunk.map(row => JSON.stringify(row)).join('\n') + '\n'
    writeStream.write(batch)
  }

  await new Promise<void>((resolve) => writeStream.end(() => resolve()))

  console.log('[DEBUG] parseExcelWithXlsxChunked: complete', {
    rows: limitedData.length, columns: columns.length,
    elapsed: ((Date.now() - t0) / 1000).toFixed(1) + 's'
  })

  return { columns, rowCount: limitedData.length, previewData }
}

// ─────────────────────────────────────────────
// 编码检测 - 探测文件多个位置避免因前 8KB 无中文而误判
// ─────────────────────────────────────────────
async function detectEncoding(filePath: string): Promise<'utf-8' | 'gbk' | 'gb18030'> {
  const stats = fsSync.statSync(filePath)
  const fileSize = stats.size

  // 探测点：文件头部、1/4、1/2、3/4 处
  const probeCount = 4
  const probeSize = Math.min(16384, Math.max(4096, Math.floor(fileSize / probeCount)))
  const probePoints: number[] = [
    0,
    Math.floor(fileSize * 0.25),
    Math.floor(fileSize * 0.5),
    Math.floor(fileSize * 0.75)
  ]

  const fd = fsSync.openSync(filePath, 'r')

  for (const pos of probePoints) {
    if (pos >= fileSize) break
    const actualSize = Math.min(probeSize, fileSize - pos)
    const probeBuffer = Buffer.alloc(actualSize)
    const bytesRead = fsSync.readSync(fd, probeBuffer, 0, actualSize, pos)
    const slice = probeBuffer.slice(0, bytesRead)

    // BOM 检测（仅在文件开头检测）
    if (pos === 0 && slice.length >= 3 && slice[0] === 0xEF && slice[1] === 0xBB && slice[2] === 0xBF) {
      fsSync.closeSync(fd)
      return 'utf-8'
    }

    // 统计高字节（> 0x80，即非 ASCII 字符）比例
    let highByteCount = 0
    for (let i = 0; i < slice.length; i++) {
      if (slice[i] > 0x80) highByteCount++
    }

    if (highByteCount === 0) continue

    const highByteRatio = highByteCount / slice.length
    // 高字节比例超过 1%，进一步检查是否为 GBK
    if (highByteRatio > 0.01) {
      // 方法 1：UTF-8 解码后看替换字符（U+FFFD）的数量
      const text = slice.toString('utf-8')
      const ffdMatches = text.match(/\uFFFD/g)
      const ffdCount = ffdMatches ? ffdMatches.length : 0
      // 若存在替换字符，基本可确定是 GBK
      if (ffdCount > 0) {
        fsSync.closeSync(fd)
        return 'gbk'
      }

      // 方法 2：检查高字节是否构成合法的 GBK 双字节序列
      // GBK 首字节范围 0x81-0xFE，次字节范围 0x40-0xFE（除 0x7F）
      let gbkLikePairs = 0
      for (let i = 0; i < slice.length - 1; i++) {
        const b1 = slice[i]
        const b2 = slice[i + 1]
        if (b1 >= 0x81 && b1 <= 0xFE && b2 >= 0x40 && b2 <= 0xFE && b2 !== 0x7F) {
          gbkLikePairs++
        }
      }

      if (gbkLikePairs > highByteCount * 0.3) {
        // 大量字节组成 GBK 风格的双字节对 → 很可能是 GBK
        fsSync.closeSync(fd)
        return 'gbk'
      }

      // 方法 3：尝试用 GBK 解码，看是否产生更多中文字符
      try {
        const gbkText = iconv.decode(slice, 'gbk')
        const chineseChars = gbkText.match(/[\u4e00-\u9fa5]/g)
        if (chineseChars && chineseChars.length >= 2) {
          fsSync.closeSync(fd)
          return 'gbk'
        }
      } catch {
        // 继续下一个探测点
      }
    }
  }

  fsSync.closeSync(fd)
  return 'utf-8'
}

// ─────────────────────────────────────────────
// 读取数据分块（支持 JSONL 流式读取）
// 等价于 Python: 从已分块的文件中读取指定范围
// ─────────────────────────────────────────────
export async function getDataChunk(
  dataFile: string,
  startRow: number,
  chunkSize: number = CHUNK_SIZE
): Promise<FileDataChunk> {
  const endRow = startRow + chunkSize
  const rows: Record<string, unknown>[] = []
  let totalCount = 0
  let currentIndex = 0

  // 判断格式：如果是 .jsonl，用 readline 逐行读取
  if (dataFile.endsWith('.jsonl')) {
    return new Promise<FileDataChunk>((resolve, reject) => {
      const rl = readline.createInterface({
        input: createReadStream(dataFile, { encoding: 'utf-8' }),
        crlfDelay: Infinity
      })

      rl.on('line', (line) => {
        if (!line.trim()) return
        totalCount++

        if (currentIndex >= startRow && currentIndex < endRow) {
          try {
            rows.push(JSON.parse(line))
          } catch {
            rows.push({})
          }
        }
        currentIndex++
      })

      rl.on('close', () => {
        resolve({
          data: rows,
          totalRows: totalCount,
          hasMore: endRow < totalCount
        })
      })

      rl.on('error', (err) => {
        reject(err)
      })
    })
  }

  // 旧格式：JSON 数组（向后兼容）
  const content = await fs.readFile(dataFile, 'utf-8')
  const allData: Record<string, unknown>[] = JSON.parse(content)
  const chunk = allData.slice(startRow, endRow)
  return {
    data: chunk,
    totalRows: allData.length,
    hasMore: endRow < allData.length
  }
}

// ─────────────────────────────────────────────
// 根据 fileId 获取文件信息
// ─────────────────────────────────────────────
export async function getFileById(fileId: string): Promise<ParsedFile | null> {
  const db = getDatabase()
  if (!db) return null

  console.log('[DEBUG] getFileById called with:', fileId)

  const result = db.exec(
    `SELECT file_id, filename, size, row_count, columns, data_file, task_id FROM files WHERE file_id = ?`,
    [fileId]
  )

  if (!result.length || !result[0].values.length) {
    console.log('[DEBUG] No data found for fileId:', fileId)
    return null
  }

  const row = result[0].values[0]
  const columns = JSON.parse(row[4] as string || '[]')
  const dataFile = row[5] as string | undefined

  console.log('[DEBUG] File loaded from DB:', {
    fileId: row[0],
    filename: row[1],
    rowCount: row[3],
    columnsLength: columns.length,
    dataFile
  })

  // 从数据文件读取前 100 行作为预览
  let previewData: Record<string, unknown>[] = []
  if (dataFile) {
    try {
      const chunk = await getDataChunk(dataFile, 0, 100)
      previewData = chunk.data
    } catch (error) {
      console.error('[ERROR] Failed to load data file:', error)
    }
  }

  return {
    fileId: row[0] as string,
    filename: row[1] as string,
    size: row[2] as number,
    rowCount: row[3] as number,
    columns,
    dataFile,
    dataFormat: dataFile?.endsWith('.jsonl') ? 'jsonl' : 'json',
    previewData,
    taskId: row[6] as string || undefined
  }
}

// ────────────────────────────────────────────
// 获取最近上传的文件列表（最多5条）
// ────────────────────────────────────────────
export async function getRecentFiles(limit: number = 5): Promise<ParsedFile[]> {
  const db = getDatabase()
  if (!db) return []

  const result = db.exec(
    `SELECT file_id, filename, size, row_count, columns, task_id, created_at
     FROM files
     ORDER BY created_at DESC
     LIMIT ?`,
    [limit]
  )

  if (!result.length || !result[0].values.length) {
    return []
  }

  const files: ParsedFile[] = []
  for (const row of result[0].values) {
    files.push({
      fileId: row[0] as string,
      filename: row[1] as string,
      size: row[2] as number,
      rowCount: row[3] as number,
      columns: JSON.parse(row[4] as string || '[]'),
      taskId: row[5] as string || undefined,
      createdAt: row[6] as string || undefined
    })
  }
  return files
}

// ────────────────────────────────────────────
// 删除单个文件及相关数据
// ────────────────────────────────────────────
export function deleteFile(fileId: string): boolean {
  const db = getDatabase()
  if (!db) return false

  try {
    // 先查 data_file 和 task_id
    const result = db.exec(
      `SELECT data_file, task_id FROM files WHERE file_id = ?`,
      [fileId]
    )

    if (!result.length || !result[0].values.length) return false

    const dataFile = (result[0].values[0][0] as string) || ''
    const taskId = (result[0].values[0][1] as string) || ''

    // 删除物理文件
    if (dataFile) {
      fs.unlink(dataFile).catch(err => {
        console.warn('[WARN] Failed to delete data file:', dataFile, err.message)
      })
    }

    // 删除关联数据
    if (taskId) {
      db.run(`DELETE FROM mappings WHERE task_id = ?`, [taskId])
      db.run(`DELETE FROM logs WHERE task_id = ?`, [taskId])
    }
    db.run(`DELETE FROM files WHERE file_id = ?`, [fileId])

    saveDatabase()
    console.log(`[DEBUG] Deleted file ${fileId}`)
    return true
  } catch (err) {
    console.error('[ERROR] deleteFile failed:', err)
    return false
  }
}

// ────────────────────────────────────────────
// 清理超过保留数量的历史文件
// ────────────────────────────────────────────
export function cleanupOldFiles(keep: number = 5): void {
  const db = getDatabase()
  if (!db) return

  try {
    const result = db.exec(
      `SELECT file_id, data_file, task_id FROM files ORDER BY created_at DESC LIMIT -1 OFFSET ?`,
      [keep]
    )

    if (!result.length || !result[0].values.length) return

    const toDelete: { fileId: string; dataFile: string; taskId: string }[] = []
    for (const row of result[0].values) {
      toDelete.push({
        fileId: row[0] as string,
        dataFile: (row[1] as string) || '',
        taskId: (row[2] as string) || ''
      })
    }

    for (const f of toDelete) {
      if (f.dataFile) {
        fs.unlink(f.dataFile).catch(err => {
          console.warn('[WARN] Failed to delete data file:', f.dataFile, err.message)
        })
      }
      if (f.taskId) {
        db.run(`DELETE FROM mappings WHERE task_id = ?`, [f.taskId])
        db.run(`DELETE FROM logs WHERE task_id = ?`, [f.taskId])
      }
      db.run(`DELETE FROM files WHERE file_id = ?`, [f.fileId])
    }

    saveDatabase()
    console.log(`[DEBUG] Cleaned up ${toDelete.length} old files`)
  } catch (err) {
    console.error('[ERROR] cleanupOldFiles failed:', err)
  }
}

// ─────────────────────────────────────────────
// 目录工具
// ─────────────────────────────────────────────
export function getUploadDir(): string {
  return UPLOAD_DIR
}

export { UPLOAD_DIR, DATA_DIR }
