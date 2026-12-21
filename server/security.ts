import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
  timingSafeEqual,
  scrypt,
} from 'node:crypto'
import * as OTPAuth from 'otpauth'
export const token = () => randomBytes(32).toString('base64url')
export const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')
export function seal(key: Buffer, context: string, data: string | Buffer): Buffer {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  cipher.setAAD(Buffer.from(context))
  return Buffer.concat([iv, cipher.update(Buffer.from(data)), cipher.final(), cipher.getAuthTag()])
}
export function openSeal(key: Buffer, context: string, bytes: Uint8Array): Buffer {
  const d = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
  d.setAAD(Buffer.from(context))
  d.setAuthTag(bytes.subarray(-16))
  return Buffer.concat([d.update(bytes.subarray(12, -16)), d.final()])
}
export function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scrypt(password, salt, 32, { N: 1 << 17, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) =>
      err ? reject(err) : resolve(key),
    ),
  )
}
export async function passwordHash(password: string) {
  const salt = randomBytes(16)
  return 's1:' + salt.toString('hex') + ':' + (await derive(password, salt)).toString('hex')
}
export async function checkPassword(password: string, record?: string | null) {
  const [, salt, hash] = (record || '').split(':')
  const test = await derive(password, Buffer.from(salt || '00'.repeat(16), 'hex'))
  return !!hash && timingSafeEqual(test, Buffer.from(hash, 'hex'))
}
export function otp(label: string, secret?: string) {
  return new OTPAuth.TOTP({
    issuer: 'Nexo Redes',
    label,
    algorithm: 'SHA1',
    digits: 6,
    period: 30,
    secret: secret ? OTPAuth.Secret.fromBase32(secret) : new OTPAuth.Secret({ size: 20 }),
  })
}
export function verifyOtp(secret: string, value: string, last: number | null) {
  const timestamp = Date.now()
  const delta = otp('Nexo', secret).validate({ token: value, window: 1, timestamp })
  if (delta === null) return null
  const slot = Math.floor(timestamp / 30000) + delta
  return last === null || slot > last ? slot : null
}
