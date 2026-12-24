const GITHUB_API = "https://api.github.com";

function getHeaders() {
  if (!process.env.GITHUB_TOKEN) {
    throw new Error("GITHUB_TOKEN is missing from environment variables.");
  }

  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json"
  };
}

async function githubRequest(endpoint, options = {}) {
  const response = await fetch(`${GITHUB_API}${endpoint}`, {
    ...options,
    headers: {
      ...getHeaders(),
      ...options.headers
    }
  });

  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(
      `GitHub API error (${response.status}): ${
        data.message || "Unknown error"
      }`
    );
  }

  return data;
}

async function verifyRepositoryAccess() {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;

  if (!owner || !repo) {
    throw new Error("GitHub owner or repository is missing.");
  }

  return githubRequest(`/repos/${owner}/${repo}`);
}

async function getFile(owner, repo, path, branch) {
  const endpoint =
    `/repos/${owner}/${repo}/contents/${path}` +
    `?ref=${encodeURIComponent(branch)}`;

  try {
    return await githubRequest(endpoint);
  } catch (error) {
    if (error.message.includes("404")) {
      return null;
    }

    throw error;
  }
}

async function commitFiles(files, message) {
  const owner = process.env.GITHUB_OWNER;
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";

  if (!owner || !repo) {
    throw new Error("GitHub configuration is incomplete.");
  }

  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("No files provided for GitHub commit.");
  }

  const repository = await verifyRepositoryAccess();

  const ref = await githubRequest(
    `/repos/${owner}/${repo}/git/ref/heads/${branch}`
  );

  const latestCommitSha = ref.object.sha;

  const latestCommit = await githubRequest(
    `/repos/${owner}/${repo}/git/commits/${latestCommitSha}`
  );

  const baseTreeSha = latestCommit.tree.sha;

  const treeItems = [];

  for (const file of files) {
    if (!file.path || typeof file.content !== "string") {
      throw new Error("Invalid file path or content.");
    }

    const blob = await githubRequest(
      `/repos/${owner}/${repo}/git/blobs`,
      {
        method: "POST",
        body: JSON.stringify({
          content: file.content,
          encoding: "utf-8"
        })
      }
    );

    treeItems.push({
      path: file.path,
      mode: "100644",
      type: "blob",
      sha: blob.sha
    });
  }

  const tree = await githubRequest(
    `/repos/${owner}/${repo}/git/trees`,
    {
      method: "POST",
      body: JSON.stringify({
        base_tree: baseTreeSha,
        tree: treeItems
      })
    }
  );

  const newCommit = await githubRequest(
    `/repos/${owner}/${repo}/git/commits`,
    {
      method: "POST",
      body: JSON.stringify({
        message,
        tree: tree.sha,
        parents: [latestCommitSha]
      })
    }
  );

  await githubRequest(
    `/repos/${owner}/${repo}/git/refs/heads/${branch}`,
    {
      method: "PATCH",
      body: JSON.stringify({
        sha: newCommit.sha,
        force: false
      })
    }
  );

  return {
    repository: repository.full_name,
    branch,
    commitSha: newCommit.sha,
    commitUrl: newCommit.html_url
  };
}

module.exports = {
  verifyRepositoryAccess,
  commitFiles
};
