/**
 * Small HTTP helpers shared by the preview server's routes and lifecycle.
 */

import fs from 'node:fs';
import path from 'node:path';
import { IMAGE_MIME_TYPES } from '../../lib/core/assets.js';

export const MIME = {
  ...IMAGE_MIME_TYPES,
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.pdf': 'application/pdf',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

const MAX_BODY = 4 * 1024 * 1024;

export const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function reject(status, message) {
  throw new RequestError(status, message);
}

export function json(res, status, payload) {
  const body = `${JSON.stringify(payload, null, 2)}\n`;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

export function readBody(req) {
  return new Promise((resolve, rej) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY) {
        rej(new RequestError(413, `Request body exceeds ${MAX_BODY} bytes.`));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text.trim()) return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        rej(new RequestError(400, 'Request body must be JSON.'));
      }
    });
    req.on('error', rej);
  });
}

export function assertDocument(file) {
  const ext = path.extname(file).toLowerCase();
  if (!['.mdx', '.md', '.mmd', '.mermaid'].includes(ext)) {
    reject(400, `Not an .mdx, .md, .mmd or .mermaid file: ${file}`);
  }
  try {
    fs.statSync(file);
  } catch {
    reject(404, `Input does not exist: ${file}`);
  }
  return ext;
}

export function sessionName(value) {
  return /^[A-Za-z0-9_-]{1,40}$/.test(value || '') ? value : 'default';
}

export function hostAllowed(hostHeader, port) {
  if (!hostHeader) return false;
  const allowed = new Set([
    `127.0.0.1:${port}`,
    `localhost:${port}`,
    `[::1]:${port}`,
    '127.0.0.1',
    'localhost',
    '[::1]'
  ]);
  return allowed.has(hostHeader.toLowerCase());
}
