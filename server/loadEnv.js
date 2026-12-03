import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { apiRuntimeSettings } from './services/apiRuntime.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runtime = apiRuntimeSettings();
const controlSocket = process.env.MATTER_API_CONTROL_SOCKET;
const configDirectory = runtime?.sharedRoot || __dirname;
dotenv.config({ path: path.join(configDirectory, '.env') });

dotenv.config({ path: path.join(configDirectory, '.env.local'), override: true });
if (runtime) {
  process.env.PORT = String(runtime.port);
  process.env.MATTER_API_RELEASE = runtime.releaseId;
  process.env.MATTER_API_PORT = String(runtime.port);
  process.env.MATTER_SHARED_SERVER_ROOT = runtime.sharedRoot;
  process.env.MATTER_API_WEB_ONLY = '1';
  process.env.MATTER_API_CONTROL_SOCKET = controlSocket || '';
  process.env.MATTER_RELEASE_SHA = runtime.releaseId.slice(0, 40);
  process.env.MATTER_ACTIVITY_JOURNAL_DIR = path.join(__dirname, '.activity-journal');
}
