import 'dotenv/config';
import express from 'express';
import reportRouter from './routes/report';
import healthRouter from './routes/health';

const app = express();
app.use(express.json());

app.use('/health', healthRouter);
app.use('/', reportRouter);

const PORT = parseInt(process.env.PORT || '4000', 10);
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Reports listening on ${PORT}`);
});

