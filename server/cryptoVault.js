const crypto = require('crypto');

// Ephemeral AES-256 key for the running demo instance
const VAULT_KEY = crypto.scryptSync('safeshift-icc-evidence-vault-2026', 'safeshift-salt', 32);

function sha256(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

function encryptEvidencePayload(plaintextObj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', VAULT_KEY, iv);
  const json = JSON.stringify(plaintextObj);
  const encrypted = Buffer.concat([cipher.update(json, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    algorithm: 'AES-256-GCM',
    iv: iv.toString('hex'),
    authTag: authTag.toString('hex'),
    ciphertext: encrypted.toString('hex'),
  };
}

function decryptEvidencePayload(enc) {
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    VAULT_KEY,
    Buffer.from(enc.iv, 'hex')
  );
  decipher.setAuthTag(Buffer.from(enc.authTag, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(enc.ciphertext, 'hex')),
    decipher.final(),
  ]);
  return JSON.parse(decrypted.toString('utf8'));
}

function computeEvidenceHash({ index, timestamp, alert_id, event_type, summary, encrypted_ref, previous_hash }) {
  const canonical = JSON.stringify({
    index,
    timestamp,
    alert_id,
    event_type,
    summary,
    encrypted_ref,
    previous_hash,
  });
  return sha256(canonical);
}

function createEvidenceBlock(chain, { alert_id, event_type, summary, raw_evidence }) {
  const index = chain.length;
  const timestamp = new Date().toISOString();
  const previous_hash = index === 0 ? '0'.repeat(64) : chain[index - 1].hash;
  const encrypted = encryptEvidencePayload(raw_evidence);
  const encrypted_ref = `vault://aes256/${alert_id}/${encrypted.iv.slice(0, 12)}.enc`;

  const hash = computeEvidenceHash({
    index,
    timestamp,
    alert_id,
    event_type,
    summary,
    encrypted_ref,
    previous_hash,
  });

  const block = {
    index,
    timestamp,
    alert_id,
    event_type,
    summary,
    encrypted_ref,
    encrypted_payload: encrypted,
    previous_hash,
    hash,
    access_log: [],
  };

  chain.push(block);
  return block;
}

function verifyEvidenceChain(chain) {
  for (let i = 0; i < chain.length; i++) {
    const block = chain[i];
    const expectedPrev = i === 0 ? '0'.repeat(64) : chain[i - 1].hash;
    if (block.previous_hash !== expectedPrev) {
      return {
        valid: false,
        broken_at_index: i,
        reason: `Previous hash mismatch at block #${i}`,
        total_blocks: chain.length,
      };
    }
    const recomputed = computeEvidenceHash({
      index: block.index,
      timestamp: block.timestamp,
      alert_id: block.alert_id,
      event_type: block.event_type,
      summary: block.summary,
      encrypted_ref: block.encrypted_ref,
      previous_hash: block.previous_hash,
    });
    if (recomputed !== block.hash) {
      return {
        valid: false,
        broken_at_index: i,
        reason: `SHA-256 content hash mismatch at block #${i} (possible tampering)`,
        total_blocks: chain.length,
      };
    }
  }
  return {
    valid: true,
    broken_at_index: null,
    reason: 'All blocks verified against SHA-256 chain',
    total_blocks: chain.length,
  };
}

module.exports = {
  createEvidenceBlock,
  verifyEvidenceChain,
  decryptEvidencePayload,
};
