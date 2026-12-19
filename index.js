
import express from 'express';
import cors from 'cors';
import 'dotenv/config';

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(cors());
app.use(express.json());

// Home route
app.get('/', (req, res) => {
  res.send('Bechedaw Server is Running!');
});

// Start server
app.listen(PORT, () => {
  console.log(`Bechedaw server listening on port ${PORT}`);
});
