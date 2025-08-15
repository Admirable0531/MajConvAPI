import crypto from 'crypto';

export function hashFolderName(name) {
  return crypto.createHash('sha1').update(name, 'utf8').digest('hex');
}
