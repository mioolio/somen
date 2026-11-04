import { createDecipheriv } from 'node:crypto';

/** Boundary: decode existing SNS V2 image bytes with this bound account's
 * native-issued AES/XOR credentials. No process access, files or network. */
export function decodeMomentsImage(bytes, { aesKey, xorKey }) {
  const aesSize = bytes.readUInt32LE(6), xorSize = bytes.readUInt32LE(10);
  const encryptedSize = aesSize + 16 - aesSize % 16;
  const decipher = createDecipheriv('aes-128-ecb', Buffer.from(aesKey), null);
  const prefix = Buffer.concat([decipher.update(bytes.subarray(15, 15 + encryptedSize)), decipher.final()]);
  const middle = bytes.subarray(15 + encryptedSize, bytes.length - xorSize);
  const tail = Buffer.from(bytes.subarray(bytes.length - xorSize));
  for (let index = 0; index < tail.length; index++) tail[index] ^= xorKey;
  return Buffer.concat([prefix, middle, tail]);
}
