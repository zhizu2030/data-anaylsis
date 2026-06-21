import { Router } from 'express'
import { v4 as uuidv4 } from 'uuid'
import path from 'path'
import fs from 'fs/promises'
import { createReadStream } from 'fs'
import * as readline from 'readline'
import multer from 'multer'
import upload from '../middleware/upload.js'
import { parseFile, parseFileAsync, createUploadEntry, getFileById, getParseStatus, getRecentFiles, cleanupOldFiles, deleteFile, UPLOAD_DIR, getDataChunk } from '../services/fileService.js'
import { analyzeFields, getAnalysisProgress, cleanupAnalysisProgress, type FieldAnalysis } from '../services/agnesService.js'
import { saveMappings, getMappingsByTaskId, applyMappings } from '../services/mappingService.js'
import { exportData, escapeCsvField } from '../services/exportService.js'
import { createLog, getAllLogs, getLogsByTaskId } from '../services/logService.js'
import { generateFieldIds } from '../services/aiService.js'
import iconv from 'iconv-lite'

const router = Router()

// Test endpoint to verify server is running
router.get('/test', (req, res) => {
  console.log('[DEBUG] Test endpoint called')
  res.status(200).json({
    success: true,
    message: 'Server is running',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  })
})

// Test POST endpoint to verify server can handle POST requests
router.post('/test', (req, res) => {
  console.log('[DEBUG] POST Test endpoint called with body:', req.body)
  res.status(200).json({
    success: true,
    message: 'POST request received',
    receivedData: req.body,
    timestamp: new Date().toISOString()
  })
})

// Upload file - async pattern: upload first, parse in background
router.post('/upload', async (req, res) => {
  console.log('[DEBUG] Upload request received:', {
    method: req.method,
    url: req.url,
    headers: {
      'content-type': req.headers['content-type'],
      'content-length': req.headers['content-length']
    }
  })

  try {
    // Wrap multer upload in a promise to catch errors
    await new Promise<void>((resolve, reject) => {
      upload.single('file')(req, res, (err: any) => {
        if (err) {
          console.error('[ERROR] Multer error:', err)
          if (err instanceof multer.MulterError) {
            if (err.code === 'LIMIT_FILE_SIZE') {
              const fileSize = err.field?.size || req.headers['content-length'] || 0
              const fileSizeMB = (parseInt(fileSize.toString()) / (1024 * 1024)).toFixed(1)
              reject(new Error(`文件大小超出最大限制（150MB），当前文件大小：${fileSizeMB}MB`))
            } else {
              reject(new Error(`文件上传错误: ${err.message}`))
            }
          } else {
            reject(err)
          }
        } else {
          resolve()
        }
      })
    })

    if (!req.file) {
      console.error('[ERROR] No file received')
      res.status(400).json({ success: false, error: '没有上传文件' })
      return
    }

    console.log('[DEBUG] File received:', {
      originalname: req.file.originalname,
      size: req.file.size,
      fileSizeMB: (req.file.size / (1024 * 1024)).toFixed(2) + ' MB'
    })

    const taskId = uuidv4()
    const filePath = req.file.path

    let originalFilename = req.file.originalname

    const decodeMethods = [
      () => req.file.originalname,
      () => decodeURIComponent(req.file.originalname),
      () => {
        const buffer = Buffer.from(req.file.originalname, 'binary')
        return buffer.toString('utf-8')
      },
      () => {
        const buffer = Buffer.from(req.file.originalname, 'binary')
        return iconv.decode(buffer, 'GBK')
      }
    ]

    for (const decodeFn of decodeMethods) {
      try {
        const decoded = decodeFn()
        if (/[\u4e00-\u9fa5]/.test(decoded)) {
          originalFilename = decoded
          break
        }
      } catch {
        // Continue to next method
      }
    }

    // Create upload entry immediately
    const fileId = createUploadEntry(filePath, originalFilename, req.file.size, taskId)

    await createLog({
      taskId,
      step: 'file_upload',
      status: 'info',
      message: `文件上传完成: ${originalFilename}`,
      details: { filename: originalFilename, size: req.file.size }
    })

    await createLog({
      taskId,
      step: 'file_parse',
      status: 'info',
      message: '正在后台解析文件...',
      details: {}
    })

    // Return response immediately
    res.status(200).json({
      success: true,
      data: {
        fileId,
        taskId,
        filename: originalFilename,
        size: req.file.size,
        status: 'parsing'
      }
    })

    console.log('[DEBUG] Upload response sent, starting async parse for fileId:', fileId)

    // Parse file in background (non-blocking)
    setImmediate(() => {
      parseFileAsync(fileId, filePath, originalFilename)
    })
  } catch (error) {
    console.error('[ERROR] Upload failed:', error)
    if (error instanceof Error) {
      console.error('[ERROR] Error stack:', error.stack)
    }

    // Clean up uploaded file if it exists
    if (req.file?.path) {
      try {
        await fs.unlink(req.file.path)
      } catch (cleanupError) {
        console.error('[ERROR] Failed to clean up uploaded file:', cleanupError)
      }
    }

    const message = error instanceof Error ? error.message : '未知错误'
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: message })
    }
  }
})

// Get upload parsing status
router.get('/upload-status/:fileId', (req, res) => {
  const { fileId } = req.params
  const status = getParseStatus(fileId)
  if (!status) {
    res.status(404).json({ success: false, error: '文件状态未找到' })
    return
  }

  res.json({
    success: true,
    data: {
      fileId: status.fileId,
      filename: status.filename,
      size: status.size,
      status: status.status,
      rowCount: status.rowCount,
      columns: status.columns,
      dataFile: status.dataFile,
      previewData: status.previewData,
      error: status.error,
      taskId: status.taskId
    }
  })
})

// Analyze fields - 异步处理，避免字段多时超时
router.post('/analyze', async (req, res) => {
  try {
    const { fileId, taskId } = req.body

    if (!fileId || !taskId) {
      res.status(400).json({ success: false, error: '缺少 fileId 或 taskId' })
      return
    }

    const file = await getFileById(fileId)
    if (!file) {
      res.status(404).json({ success: false, error: '文件不存在' })
      return
    }

    console.log('[DEBUG] Analyze request:', { fileId, taskId })
    console.log('[DEBUG] File columns:', file.columns)
    console.log('[DEBUG] File rowCount:', file.rowCount)

    await createLog({
      taskId,
      step: 'field_analysis',
      status: 'info',
      message: '正在分析字段统计...',
      details: { columns: file.columns, totalRows: file.rowCount }
    })

    // 立即返回响应：分析将在后台进行
    res.json({
      success: true,
      message: '分析已启动',
      data: {
        taskId,
        totalFields: file.columns.length,
        status: 'processing'
      }
    })

    // 在后台异步处理分析
    setImmediate(async () => {
      try {
        // 加载数据进行分析
        let fullData: Record<string, unknown>[] = []
        if (file.dataFile) {
          try {
            const isJSONL = file.dataFile.endsWith('.jsonl')
            if (isJSONL) {
              console.log('[DEBUG] Loading JSONL data file for analysis...')
              const lines: string[] = []
              const lineStream = createReadStream(file.dataFile, { encoding: 'utf-8' })
              const rl = readline.createInterface({
                input: lineStream,
                crlfDelay: Infinity
              })

              for await (const line of rl) {
                if (!line.trim()) continue
                lines.push(line)
                if (lines.length >= 200000) break // 限制行数
              }

              fullData = lines.map(l => {
                try { return JSON.parse(l) } catch { return {} }
              })
              console.log('[DEBUG] JSONL loaded:', fullData.length, 'rows')
            } else {
              const content = await fs.readFile(file.dataFile, 'utf-8')
              fullData = JSON.parse(content)
            }
          } catch (error) {
            console.error('[ERROR] Failed to load data file for analysis:', error)
            fullData = file.previewData
          }
        } else {
          fullData = file.previewData
        }

        console.log('[DEBUG] File full data length:', fullData.length)

        // 分析字段
        const result = await analyzeFields(file.columns, fullData, taskId)

        console.log('[DEBUG] Analysis result fields count:', result.fields.length)

        await createLog({
          taskId,
          step: 'field_analysis',
          status: 'success',
          message: '字段分析完成',
          details: { fieldCount: result.fields.length }
        })
      } catch (err) {
        console.error('[ERROR] Background analysis failed:', err)
        await createLog({
          taskId,
          step: 'field_analysis',
          status: 'error',
          message: '字段分析失败: ' + (err instanceof Error ? err.message : String(err)),
          details: {}
        })
      }
    })
  } catch (error) {
    console.error('[ERROR] Analyze request setup failed:', error)
    const message = error instanceof Error ? error.message : '未知错误'
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: message })
    }
  }
})

// 查询分析进度
router.get('/analyze-progress/:taskId', (req, res) => {
  try {
    const { taskId } = req.params
    const progress = getAnalysisProgress(taskId)

    if (!progress) {
      res.status(404).json({ success: false, error: '未找到分析任务' })
      return
    }

    res.json({
      success: true,
      data: {
        taskId: progress.taskId,
        totalFields: progress.totalFields,
        processedFields: progress.processedFields,
        currentField: progress.currentField,
        status: progress.status,
        fields: progress.fields,
        error: progress.error,
        percent: progress.totalFields > 0
          ? Math.round((progress.processedFields / progress.totalFields) * 1000) / 10
          : 0,
        elapsedSeconds: Math.round((Date.now() - progress.startTime) / 1000)
      }
    })
  } catch (error) {
    console.error('[ERROR] analyze-progress:', error)
    res.status(500).json({ success: false, error: '查询进度失败' })
  }
})

// 清理分析进度（分析完成后调用）
router.delete('/analyze-progress/:taskId', (req, res) => {
  try {
    const { taskId } = req.params
    cleanupAnalysisProgress(taskId)
    res.json({ success: true, message: '已清理分析进度' })
  } catch (error) {
    console.error('[ERROR] cleanup-analysis-progress:', error)
    res.status(500).json({ success: false, error: '清理失败' })
  }
})

// Get file fields
router.get('/fields/:fileId', async (req, res) => {
  try {
    const { fileId } = req.params
    const file = await getFileById(fileId)

    if (!file) {
      res.status(404).json({ success: false, error: '文件不存在' })
      return
    }

    res.json({
      success: true,
      data: {
        fileId: file.fileId,
        filename: file.filename,
        size: file.size,
        rowCount: file.rowCount,
        columns: file.columns,
        previewData: file.previewData,
        taskId: file.taskId || null
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Get recent files (last 5)
router.get('/files/recent', async (req, res) => {
  try {
    const limit = parseInt(req.query.limit as string) || 5
    const files = await getRecentFiles(limit)
    res.json({
      success: true,
      data: {
        files: files.map(f => ({
          fileId: f.fileId,
          filename: f.filename,
          size: f.size,
          rowCount: f.rowCount,
          columns: f.columns,
          previewData: f.previewData,
          taskId: f.taskId || null,
          createdAt: f.createdAt || null
        }))
      }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Delete a file and its related data
router.delete('/files/:fileId', async (req, res) => {
  try {
    const { fileId } = req.params
    if (!fileId) {
      res.status(400).json({ success: false, error: '缺少 fileId' })
      return
    }
    const ok = deleteFile(fileId)
    if (ok) {
      res.json({ success: true, data: { message: '删除成功' } })
    } else {
      res.status(404).json({ success: false, error: '文件不存在或删除失败' })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Save mappings
router.post('/mapping', async (req, res) => {
  try {
    const { taskId, mappings } = req.body

    if (!taskId || !mappings) {
      res.status(400).json({ success: false, error: '缺少 taskId 或 mappings' })
      return
    }

    await createLog({
      taskId,
      step: 'mapping',
      status: 'info',
      message: '正在保存字段映射配置...',
      details: { mappingCount: mappings.length }
    })

    const savedMappings = await saveMappings({ taskId, mappings })

    await createLog({
      taskId,
      step: 'mapping',
      status: 'success',
      message: '字段映射配置已保存',
      details: { mappingCount: savedMappings.length }
    })

    res.json({
      success: true,
      data: { mappings: savedMappings }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Get mappings by taskId
router.get('/mapping/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params
    const mappings = await getMappingsByTaskId(taskId)

    res.json({
      success: true,
      data: { mappings }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Export data - 流式下载（解决大数据量内存溢出）
// CSV 格式使用真正的流式处理，内存中只保留一行数据
router.post('/export/download', async (req, res) => {
  try {
    const { fileId, taskId, format, tableName, fieldOptionMerges, mappings, includeMappingSheet } = req.body

    if (!fileId || !taskId || !format) {
      res.status(400).json({ success: false, error: '缺少必要参数' })
      return
    }

    const file = await getFileById(fileId)
    if (!file) {
      res.status(404).json({ success: false, error: '文件不存在' })
      return
    }

    // CSV 格式 + JSONL 数据文件：使用事件驱动的流式导出（内存中只保留一行）
    if (format === 'csv' && file.dataFile && file.dataFile.endsWith('.jsonl')) {
      console.log('[EXPORT] Using streaming CSV export for JSONL data...')
      
      // 获取映射关系
      const dbMappings = mappings || await getMappingsByTaskId(taskId)
      const hasMappings = dbMappings && (dbMappings as any[]).length > 0

      // 设置响应头
      const filename = `${tableName || 'export'}_${Date.now()}.csv`
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`)
      
      let isFirstRow = true
      let headers: string[] = []
      let rowCount = 0

      // 用 Promise 包裹事件驱动流程，避免 for-await 在 Express 中挂起
      await new Promise<void>((resolve, reject) => {
        const rl = readline.createInterface({
          input: createReadStream(file.dataFile as string, { encoding: 'utf-8' }),
          crlfDelay: Infinity
        })

        rl.on('line', (line) => {
          if ((line || '').trim() === '') return

          let row: Record<string, unknown>
          try { row = JSON.parse(line) } catch { return }

          let outputRow: Record<string, unknown>
          if (hasMappings) {
            outputRow = {}
            const mappingList = dbMappings as any[]
            for (const m of mappingList) {
              if (m.targetField) {
                let value = row[m.sourceField]
                if (fieldOptionMerges && m.targetField && fieldOptionMerges[m.targetField]) {
                  const valueStr = String(value ?? '')
                  const merged = fieldOptionMerges[m.targetField][valueStr]
                  if (merged !== undefined) value = merged
                }
                outputRow[m.targetField] = value
              }
            }
            if (Object.keys(outputRow).length === 0) outputRow = row
          } else {
            outputRow = row
          }

          if (isFirstRow) {
            headers = Object.keys(outputRow)
            const headerLine = headers.map((h) => {
              const str = String(h)
              if (str.includes(',') || str.includes('"') || str.includes('\n')) {
                return '"' + str.replace(/"/g, '""') + '"'
              }
              return str
            }).join(',')
            res.write('\uFEFF' + headerLine + '\n')
            isFirstRow = false
          }

          const csvLine = headers.map((h) => escapeCsvField(outputRow[h])).join(',')
          res.write(csvLine + '\n')
          rowCount++

          if (rowCount % 10000 === 0) {
            console.log('[EXPORT] Streamed ' + rowCount + ' rows...')
          }
        })

        rl.on('close', () => {
          console.log('[EXPORT] Streaming CSV export complete: ' + rowCount + ' rows')
          resolve()
        })
        
        rl.on('error', (err) => {
          console.error('[EXPORT] Readline error:', err)
          reject(err)
        })
      })

      res.end()
      return
    }

    // 非 CSV 格式或数据量较小时：使用原有方式（但检查数据量）
    console.log(`[EXPORT] Using buffered export for format: ${format}`)
    
    // Load data from file
    let fileData: Record<string, unknown>[] = []
    if (file.dataFile) {
      try {
        const isJSONL = file.dataFile.endsWith('.jsonl')
        if (isJSONL) {
          // 对于非 CSV 格式，仍需加载全部数据（但给出警告）
          console.warn(`[EXPORT] WARNING: Loading entire JSONL into memory for ${format} format. This may cause OOM for large datasets.`)
          const lines: string[] = []
          const rl = readline.createInterface({
            input: createReadStream(file.dataFile, { encoding: 'utf-8' }),
            crlfDelay: Infinity
          })
          for await (const line of rl) {
            if (!line.trim()) continue
            lines.push(line)
          }
          fileData = lines.map(l => {
            try { return JSON.parse(l) } catch { return {} }
          })
        } else {
          const content = await fs.readFile(file.dataFile, 'utf-8')
          fileData = JSON.parse(content)
        }
        console.log(`[EXPORT] Total data rows: ${fileData.length}`)
      } catch (error) {
        console.error('[ERROR] Failed to load data file for export:', error)
        fileData = file.previewData
      }
    } else {
      fileData = file.previewData
    }

    // Get mappings from DB (for applyMappings)
    const dbMappings = await getMappingsByTaskId(taskId)

    // Apply mappings if they exist
    let dataToExport = fileData
    if (dbMappings.length > 0) {
      dataToExport = applyMappings(fileData, dbMappings)
    }

    await createLog({
      taskId,
      step: 'export',
      status: 'info',
      message: `正在导出数据为 ${format.toUpperCase()} 格式...`,
      details: { format, rowCount: dataToExport.length, includeMappingSheet: !!includeMappingSheet }
    })

    const result = await exportData(dataToExport, {
      taskId,
      format,
      tableName: tableName || 'import_data',
      fieldOptionMerges: fieldOptionMerges || undefined,
      mappings: mappings || dbMappings || undefined,
      includeMappingSheet: !!includeMappingSheet
    })

    await createLog({
      taskId,
      step: 'export',
      status: 'success',
      message: `数据导出成功: ${result.filename}`,
      details: { filename: result.filename, format }
    })

    // 直接返回文件二进制流（不经过 JSON + base64）
    const bufferContent = result.content instanceof Buffer ? result.content : Buffer.from(result.content as string, 'utf-8')

    res.setHeader('Content-Type', result.mimeType)
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(result.filename)}`)
    res.setHeader('Content-Length', bufferContent.length)

    // 如果有映射文件信息，放在自定义 header 中返回
    if (result.mappingFilename && result.mappingContent) {
      const mappingBuffer = result.mappingContent instanceof Buffer
        ? result.mappingContent
        : Buffer.from(result.mappingContent as string, 'utf-8')
      res.setHeader('X-Mapping-Filename', encodeURIComponent(result.mappingFilename))
      res.setHeader('X-Mapping-Length', String(mappingBuffer.length))

      // 先发主文件，再在 trailer 里附带映射文件数据
      res.send(bufferContent)

      // 映射文件通过单独的响应头通知前端，前端需要额外请求获取（或直接在这里拼接）
      // 为简化，将两个文件打包为 zip 或分别下载：这里先只下主文件，
      // 映射文件通过另一个方式处理
    } else {
      res.send(bufferContent)
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    // 如果响应还没发送，返回错误；否则无法修改已发送的响应
    if (!res.headersSent) {
      res.status(500).json({ success: false, error: message })
    } else {
      console.error('[ERROR] Export stream error after response sent:', message)
    }
  }
})

// Export data (original - kept for backward compatibility, but frontend should use /export/download now)
router.post('/export', async (req, res) => {
  try {
    const { fileId, taskId, format, tableName, fieldOptionMerges, mappings, includeMappingSheet } = req.body

    if (!fileId || !taskId || !format) {
      res.status(400).json({ success: false, error: '缺少必要参数' })
      return
    }

    const file = await getFileById(fileId)
    if (!file) {
      res.status(404).json({ success: false, error: '文件不存在' })
      return
    }

    // Load full data from file - supports JSONL and JSON
    let fileData: Record<string, unknown>[] = []
    if (file.dataFile) {
      try {
        const isJSONL = file.dataFile.endsWith('.jsonl')
        if (isJSONL) {
          const lines: string[] = []
          const rl = readline.createInterface({
            input: createReadStream(file.dataFile, { encoding: 'utf-8' }),
            crlfDelay: Infinity
          })
          for await (const line of rl) {
            if (!line.trim()) continue
            lines.push(line)
          }
          fileData = lines.map(l => {
            try { return JSON.parse(l) } catch { return {} }
          })
        } else {
          const content = await fs.readFile(file.dataFile, 'utf-8')
          fileData = JSON.parse(content)
        }
      } catch (error) {
        console.error('[ERROR] Failed to load data file for export:', error)
        fileData = file.previewData
      }
    } else {
      fileData = file.previewData
    }

    // Get mappings from DB (for applyMappings)
    const dbMappings = await getMappingsByTaskId(taskId)

    // Apply mappings if they exist
    let dataToExport = fileData
    if (dbMappings.length > 0) {
      dataToExport = applyMappings(fileData, dbMappings)
    }

    await createLog({
      taskId,
      step: 'export',
      status: 'info',
      message: `正在导出数据为 ${format.toUpperCase()} 格式...`,
      details: { format, rowCount: dataToExport.length, includeMappingSheet: !!includeMappingSheet }
    })

    const result = await exportData(dataToExport, {
      taskId,
      format,
      tableName: tableName || 'import_data',
      fieldOptionMerges: fieldOptionMerges || undefined,
      mappings: mappings || dbMappings || undefined,
      includeMappingSheet: !!includeMappingSheet
    })

    await createLog({
      taskId,
      step: 'export',
      status: 'success',
      message: `数据导出成功: ${result.filename}`,
      details: { filename: result.filename, format }
    })

    const responseData: Record<string, unknown> = {
      filename: result.filename,
      mimeType: result.mimeType,
      content: result.content instanceof Buffer ? result.content.toString('base64') : result.content,
      isBase64: result.content instanceof Buffer
    }

    // 如果有额外的映射文件（CSV/JSON/SQL 格式），也返回给前端
    if (result.mappingFilename && result.mappingContent) {
      responseData.mappingFilename = result.mappingFilename
      responseData.mappingContent = result.mappingContent instanceof Buffer
        ? result.mappingContent.toString('base64')
        : result.mappingContent
      responseData.hasMappingFile = true
    }

    res.json({
      success: true,
      data: responseData
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Get logs
router.get('/logs', async (req, res) => {
  try {
    const { taskId, limit } = req.query

    let logs
    if (taskId) {
      logs = await getLogsByTaskId(taskId as string)
    } else {
      logs = await getAllLogs(limit ? parseInt(limit as string) : 100)
    }

    res.json({
      success: true,
      data: { logs }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    res.status(500).json({ success: false, error: message })
  }
})

// Generate field IDs using AI
router.post('/generate-field-ids', async (req, res) => {
  try {
    const { fields, systemPrompt } = req.body

    if (!fields || !Array.isArray(fields)) {
      res.status(400).json({ success: false, error: '缺少 fields 参数或格式错误' })
      return
    }

    console.log(`[AI] Generating field IDs for ${fields.length} fields...`)

    const results = await generateFieldIds(fields, systemPrompt)

    console.log(`[AI] Field IDs generated successfully`)

    res.json({
      success: true,
      data: { fieldIds: results }
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : '未知错误'
    console.error('[AI] Field ID generation error:', message)
    res.status(500).json({ success: false, error: message })
  }
})

export default router
