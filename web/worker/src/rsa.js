/**
 * 正方 `login_getPublicKey` 使用 RSA/ECB/PKCS1Padding。
 * Web Crypto 不提供 PKCS#1 v1.5 加密，这里按同一填充规则做模幂，
 * 与 Android `GradeRepository.encryptPassword` 对齐。
 */

function decodeBase64(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function encodeBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function bytesToBigInt(bytes) {
  let result = 0n;
  for (const byte of bytes) result = (result << 8n) + BigInt(byte);
  return result;
}

function bigIntByteLength(value) {
  if (value === 0n) return 1;
  let bits = 0;
  let current = value;
  while (current > 0n) {
    current >>= 1n;
    bits += 1;
  }
  return Math.ceil(bits / 8);
}

function bigIntToBytes(value, length) {
  const bytes = new Uint8Array(length);
  let current = value;
  for (let i = length - 1; i >= 0; i -= 1) {
    bytes[i] = Number(current & 0xffn);
    current >>= 8n;
  }
  return bytes;
}

function modPow(base, exponent, modulus) {
  if (modulus === 1n) return 0n;
  let result = 1n;
  let current = base % modulus;
  let exp = exponent;
  while (exp > 0n) {
    if (exp & 1n) result = (result * current) % modulus;
    exp >>= 1n;
    current = (current * current) % modulus;
  }
  return result;
}

export function encryptPassword(password, modulusB64, exponentB64) {
  const modulus = bytesToBigInt(decodeBase64(modulusB64));
  const exponent = bytesToBigInt(decodeBase64(exponentB64));
  const keyLength = bigIntByteLength(modulus);
  const message = new TextEncoder().encode(password);
  if (message.length > keyLength - 11) throw new Error("密码过长，无法按教务公钥加密");
  const encoded = new Uint8Array(keyLength);
  encoded[0] = 0x00;
  encoded[1] = 0x02;
  const paddingLength = keyLength - message.length - 3;
  const padding = new Uint8Array(paddingLength);
  crypto.getRandomValues(padding);
  for (let i = 0; i < paddingLength; i += 1) {
    while (padding[i] === 0) crypto.getRandomValues(padding.subarray(i, i + 1));
    encoded[2 + i] = padding[i];
  }
  encoded[2 + paddingLength] = 0x00;
  encoded.set(message, 3 + paddingLength);
  const cipher = modPow(bytesToBigInt(encoded), exponent, modulus);
  return encodeBase64(bigIntToBytes(cipher, keyLength));
}
