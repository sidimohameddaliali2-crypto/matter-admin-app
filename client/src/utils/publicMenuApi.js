import axios from 'axios';

const origin = typeof window !== 'undefined' ? window.location.origin : '';
const host = typeof window !== 'undefined' ? window.location.hostname : 'localhost';
const configured = process.env.REACT_APP_API_URL;
const local = host === 'localhost' || host === '127.0.0.1';
const baseURL = configured && (local || !/localhost|127\.0\.0\.1/.test(configured))
  ? configured : local ? 'http://localhost:5000/api' : `${origin}/api`;

export default axios.create({ baseURL });
