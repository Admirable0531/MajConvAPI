import { google } from 'googleapis';
import 'dotenv/config';

export async function getDrive() {
  // Uses GOOGLE_APPLICATION_CREDENTIALS from .env
  const auth = new google.auth.GoogleAuth({
    scopes: ['https://www.googleapis.com/auth/drive.readonly']
  });
  const client = await auth.getClient();
  return google.drive({ version: 'v3', auth: client });
}
