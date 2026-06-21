/**
 * This is a API server
 */

import express, {
  type Request,
  type Response,
  type NextFunction,
} from 'express'
import cors from 'cors'
import path from 'path'
import dotenv from 'dotenv'
import { fileURLToPath } from 'url'
import { createServer } from 'http'
import { Server as SocketIOServer } from 'socket.io'
import authRoutes from './routes/auth.js'
import dataRoutes from './routes/data.js'
import { initDatabase } from './services/database.js'
import { setSocketIO } from './services/logService.js'

// for esm mode
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

// load env
dotenv.config()

const app: express.Application = express()
const httpServer = createServer(app)

// Set server timeout to 5 minutes for large file uploads
httpServer.timeout = 300000
httpServer.keepAliveTimeout = 300000
httpServer.headersTimeout = 300000

// Socket.IO setup
const io = new SocketIOServer(httpServer, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
})

// Initialize Socket.IO in log service
setSocketIO(io)

// Socket.IO connection handler
io.on('connection', (socket) => {
  console.log('Client connected:', socket.id)

  socket.on('disconnect', () => {
    console.log('Client disconnected:', socket.id)
  })
})

app.use(cors({
  origin: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Accept', 'Origin', 'X-Requested-With'],
  credentials: true,
  maxAge: 86400
}))
app.use(express.json({ limit: '200mb' }))
app.use(express.urlencoded({ extended: true, limit: '200mb' }))

/**
 * API Routes
 */
app.use('/api/auth', authRoutes)
app.use('/api/data', dataRoutes)

/**
 * health
 */
app.use(
  '/api/health',
  (req: Request, res: Response, next: NextFunction): void => {
    res.status(200).json({
      success: true,
      message: 'ok',
    })
  },
)

/**
 * error handler middleware
 */
app.use((error: Error, req: Request, res: Response, next: NextFunction) => {
  console.error('[ERROR] Global error handler:', error)
  if (error instanceof Error) {
    console.error('[ERROR] Error stack:', error.stack)
  }
  
  // Check if headers have already been sent
  if (!res.headersSent) {
    res.status(500).json({
      success: false,
      error: error.message || 'Server internal error',
    })
  }
})

// Handle unhandled promise rejections
process.on('unhandledRejection', (reason, promise) => {
  console.error('[ERROR] Unhandled Rejection at:', promise, 'reason:', reason)
})

// Handle uncaught exceptions - DO NOT exit, just log
process.on('uncaughtException', (error) => {
  console.error('[ERROR] Uncaught Exception:', error)
  console.error('[ERROR] Stack:', error.stack)
})

// Handle SIGPIPE to prevent process crash on broken pipes
process.on('SIGPIPE', () => {
  console.log('[INFO] SIGPIPE received, ignoring')
})

/**
 * 404 handler
 */
app.use((req: Request, res: Response) => {
  res.status(404).json({
    success: false,
    error: 'API not found',
  })
})

// Initialize database before starting server
initDatabase().then(() => {
  console.log('Database initialized')
}).catch((err) => {
  console.error('Database initialization failed:', err)
})

export { httpServer, io }
export default app
