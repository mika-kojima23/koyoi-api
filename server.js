const express = require('express');
const cors = require('cors');
const { Pool } = require('pg');

const app = express();
app.use(cors());
app.use(express.json());

// SupabaseのSession pooler接続文字列を、Railwayの環境変数 DATABASE_URL に設定します
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

// 動作確認用のルート(ブラウザでアクセスした時に何か表示されるように)
app.get('/', (req, res) => {
  res.send('Koyoi API is running');
});

// 「お相手を確認する」ボタンが押された時に呼ばれるAPI
app.post('/api/match/accept', async (req, res) => {
  const { matchId } = req.body;

  if (!matchId) {
    return res.status(400).json({ success: false, error: 'matchId is required' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // 行をロックして、同時アクセスされても1人しか通さない
    const result = await client.query(
      'SELECT status FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );

    if (result.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'match not found' });
    }

    if (result.rows[0].status !== 'open') {
      await client.query('ROLLBACK');
      return res.json({ success: false, reason: 'already_matched' });
    }

    await client.query(
      'UPDATE matches SET status = $1 WHERE id = $2',
      ['matched', matchId]
    );

    await client.query('COMMIT');
    return res.json({ success: true });

  } catch (e) {
    await client.query('ROLLBACK');
    console.error(e);
    return res.status(500).json({ success: false, error: 'server error' });
  } finally {
    client.release();
  }
});

// テスト用: 新しいマッチ(募集)を1件作成するAPI
app.post('/api/match/create', async (req, res) => {
  const { area, meetingTime } = req.body;
  try {
    const result = await pool.query(
      'INSERT INTO matches (area, meeting_time) VALUES ($1, $2) RETURNING id',
      [area || null, meetingTime || null]
    );
    return res.json({ success: true, matchId: result.rows[0].id });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ success: false, error: 'server error' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
