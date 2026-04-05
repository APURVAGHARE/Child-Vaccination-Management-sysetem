// database.js
require("dotenv").config();
const { Pool } = require('pg');

const pool = new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER || 'postgres',
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME || 'vaccitrack_db',
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
});

pool.on('connect', () => {
    console.log('✅ PostgreSQL connected successfully');
});

pool.on('error', (err) => {
    console.error('Unexpected PostgreSQL error:', err);
});

async function initDatabase() {
    try {
        const client = await pool.connect();
        const result = await client.query('SELECT NOW() as time');
        console.log('✅ Database time:', result.rows[0].time);
        
        // Verify vaccines table has data
        const vaccineCount = await client.query('SELECT COUNT(*) FROM vaccines');
        console.log(`✅ ${vaccineCount.rows[0].count} vaccines loaded in master schedule`);
        
        client.release();
        console.log('✅ Database connection ready!');
        return true;
    } catch (error) {
        console.error('Database connection failed:', error.message);
        throw error;
    }
}

function getDb() {
    return pool;
}

module.exports = { initDatabase, getDb };