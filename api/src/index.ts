import 'dotenv/config';
import express from 'express';
import cookieParser from 'cookie-parser';
import { initDb, pool } from './db';
import healthRouter from './routes/health';
import verifyRouter from './routes/verify';
import authRouter from './routes/auth';
import adminRouter from './routes/admin';

const app = express();
app.use(express.json());
app.use(cookieParser());

app.use('/health', healthRouter);
app.use('/auth', authRouter);
app.use('/admin', adminRouter);
app.use('/', verifyRouter);

const PORT = parseInt(process.env.PORT || '3000', 10);

async function start() {
  await initDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`API listening on ${PORT}`);
  });
}

start().catch((err) => {
  console.error('Failed to start API', err);
  pool.end().catch(() => {});
  process.exit(1);
});

