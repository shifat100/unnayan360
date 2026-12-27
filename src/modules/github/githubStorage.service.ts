import { env } from '../../config/env';
import { AppError } from '../../middlewares/errorHandler';

interface CacheEntry<T> {
  data: T;
  expiresAt: number;
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const markdownCache = new Map<string, CacheEntry<string>>();

function getRepoConfig() {
  return {
    repo: (env.GITHUB_REPO || '').trim(),
    token: (env.GITHUB_TOKEN || '').trim(),
    branch: (env.GITHUB_BRANCH || 'main').trim(),
  };
}

export function isGithubStorageEnabled(): boolean {
  const { repo, token } = getRepoConfig();
  return Boolean(repo && token && repo.includes('/') && !token.includes('your_'));
}

function sanitizeSlug(slug: string): string {
  const clean = slug.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!clean) throw new AppError('অবৈধ ঠিকানা।', 400);
  return clean;
}

function getHeaders() {
  const { token } = getRepoConfig();
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'bd-platform-api',
    'Content-Type': 'application/json',
  };
}

async function getGithubFileMeta(filePath: string): Promise<{ content: string; sha: string } | null> {
  if (!isGithubStorageEnabled()) return null;
  const { repo, branch } = getRepoConfig();

  const url = `https://api.github.com/repos/${repo}/contents/${filePath}?ref=${encodeURIComponent(branch)}`;
  const res = await fetch(url, { headers: getHeaders() });

  if (res.status === 404) return null;
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`[GitHub Read Error] GET ${filePath} -> ${res.status}: ${errText}`);
    throw new AppError('তথ্য লোড করা যায়নি।', 502);
  }

  const json = (await res.json()) as { content: string; sha: string };
  const decoded = Buffer.from(json.content, 'base64').toString('utf8');
  return { content: decoded, sha: json.sha };
}

export async function saveMarkdownToGithub(
  folder: 'wiki' | 'plans',
  slug: string,
  markdownContent: string,
  commitMessage: string
): Promise<string> {
  const { repo, branch } = getRepoConfig();
  const safeSlug = sanitizeSlug(slug);
  const filePath = `content/${folder}/${safeSlug}.md`;
  const cleanCommitMsg = commitMessage.replace(/[\r\n]+/g, ' ').slice(0, 120);

  const existing = await getGithubFileMeta(filePath);
  const url = `https://api.github.com/repos/${repo}/contents/${filePath}`;

  const body = {
    message: cleanCommitMsg,
    content: Buffer.from(markdownContent, 'utf8').toString('base64'),
    branch,
    ...(existing ? { sha: existing.sha } : {}),
  };

  const res = await fetch(url, {
    method: 'PUT',
    headers: getHeaders(),
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    console.error(`[GitHub Write Error] PUT ${repo}/${filePath} (branch: ${branch}) -> ${res.status}: ${errText}`);
    const devHint =
      env.NODE_ENV === 'development'
        ? ` (GitHub ${res.status}: ${errText.slice(0, 160)})`
        : '';
    throw new AppError(`তথ্য সংরক্ষণ করা যায়নি। অনুগ্রহ করে পরে চেষ্টা করুন।${devHint}`, 502);
  }

  markdownCache.set(filePath, {
    data: markdownContent,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  return filePath;
}

export async function loadMarkdownFromGithub(filePath: string): Promise<string> {
  const cached = markdownCache.get(filePath);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  if (!isGithubStorageEnabled()) {
    throw new AppError('তথ্যটি পাওয়া যায়নি।', 404);
  }

  const { repo, branch } = getRepoConfig();
  const rawUrl = `https://raw.githubusercontent.com/${repo}/${branch}/${filePath}`;
  const rawRes = await fetch(rawUrl);

  if (rawRes.ok) {
    const text = await rawRes.text();
    markdownCache.set(filePath, { data: text, expiresAt: Date.now() + CACHE_TTL_MS });
    return text;
  }

  const apiFile = await getGithubFileMeta(filePath);
  if (apiFile) {
    markdownCache.set(filePath, { data: apiFile.content, expiresAt: Date.now() + CACHE_TTL_MS });
    return apiFile.content;
  }

  throw new AppError('তথ্যটি পাওয়া যায়নি।', 404);
}

export async function deleteGithubFile(filePath: string, reason: string): Promise<void> {
  if (!isGithubStorageEnabled()) return;
  const { repo, branch } = getRepoConfig();

  const existing = await getGithubFileMeta(filePath);
  if (!existing) return;

  const url = `https://api.github.com/repos/${repo}/contents/${filePath}`;
  await fetch(url, {
    method: 'DELETE',
    headers: getHeaders(),
    body: JSON.stringify({
      message: `remove: ${reason.replace(/[\r\n]+/g, ' ').slice(0, 100)}`,
      sha: existing.sha,
      branch,
    }),
  });

  markdownCache.delete(filePath);
}