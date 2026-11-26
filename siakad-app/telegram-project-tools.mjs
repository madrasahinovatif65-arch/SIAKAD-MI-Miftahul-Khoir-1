import { readdir, readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

const workspaceRoot = await realpath(path.resolve(import.meta.dirname, '..'));
const blocked = new Set(['.git', '.next', '.vercel', 'node_modules', 'coverage', 'dist', 'build', 'telegram-mcp.config.json']);
const maxFileBytes = 48_000;
const maxFiles = 20;

function isBlocked(relativePath) {
  return relativePath.split(/[\\/]/).some((part) =>
    blocked.has(part.toLowerCase()) || part.toLowerCase().startsWith('.env') ||
    /(^|\.)(secret|credential|private|token|key)(\.|$)/i.test(part),
  );
}

async function resolveWorkspacePath(relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.trim() || path.isAbsolute(relativePath)) {
    throw new Error('Path must be a non-empty relative workspace path.');
  }
  const resolved = await realpath(path.resolve(workspaceRoot, relativePath));
  if ((resolved !== workspaceRoot && !resolved.startsWith(`${workspaceRoot}${path.sep}`)) || isBlocked(path.relative(workspaceRoot, resolved))) {
    throw new Error('Path is outside allowed workspace or blocked.');
  }
  return resolved;
}

export async function listProjectFiles(relativePath = '.') {
  const directory = await resolveWorkspacePath(relativePath);
  const entries = await readdir(directory, { withFileTypes: true });
  return entries
    .filter((entry) => !isBlocked(path.join(relativePath, entry.name)))
    .slice(0, 200)
    .map((entry) => ({ path: path.join(relativePath, entry.name).replaceAll('\\', '/'), type: entry.isDirectory() ? 'directory' : 'file' }));
}

export async function readProjectFiles(paths) {
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > maxFiles) {
    throw new Error(`Provide 1–${maxFiles} relative file paths.`);
  }
  const files = [];
  for (const relativePath of paths) {
    const resolved = await resolveWorkspacePath(relativePath);
    const contents = await readFile(resolved, 'utf8');
    if (Buffer.byteLength(contents, 'utf8') > maxFileBytes) throw new Error(`File exceeds ${maxFileBytes} byte limit: ${relativePath}`);
    files.push({ path: path.relative(workspaceRoot, resolved).replaceAll('\\', '/'), contents });
  }
  return files;
}

export const projectWorkspaceRoot = workspaceRoot;