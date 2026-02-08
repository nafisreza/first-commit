// Parse GitHub URL to extract owner and repo
function parseGitHubUrl(url) {
  try {
    // Remove trailing slash and .git if present
    url = url
      .trim()
      .replace(/\.git$/, "")
      .replace(/\/$/, "");

    // Handle different GitHub URL formats
    const patterns = [
      /github\.com\/([^\/]+)\/([^\/]+)/, // https://github.com/owner/repo
      /^([^\/]+)\/([^\/]+)$/, // owner/repo
    ];

    for (const pattern of patterns) {
      const match = url.match(pattern);
      if (match) {
        return {
          owner: match[1],
          repo: match[2],
        };
      }
    }

    return null;
  } catch (error) {
    return null;
  }
}

// Format date to readable string
function formatDate(dateString) {
  const date = new Date(dateString);
  const options = {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  };
  return date.toLocaleDateString("en-US", options);
}

// Get relative time
function getRelativeTime(dateString) {
  const date = new Date(dateString);
  const now = new Date();
  const diffMs = now - date;
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const diffYears = Math.floor(diffDays / 365);

  if (diffYears > 0) {
    return `${diffYears} year${diffYears > 1 ? "s" : ""} ago`;
  } else if (diffDays > 30) {
    const months = Math.floor(diffDays / 30);
    return `${months} month${months > 1 ? "s" : ""} ago`;
  } else if (diffDays > 0) {
    return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`;
  } else {
    return "Today";
  }
}

// Fetch all commits recursively to find the oldest ones
async function fetchOldestCommits(owner, repo, perPage = 10) {
  const commitsPerPage = 100;
  let page = 1;
  let allCommits = [];
  let hasMore = true;

  // Get repository info first
  const repoResponse = await fetch(
    `https://api.github.com/repos/${owner}/${repo}`,
  );
  if (!repoResponse.ok) {
    if (repoResponse.status === 404) {
      throw new Error(
        "Repository not found. Please check the URL and make sure it's a public repository.",
      );
    }
    throw new Error(`Failed to fetch repository: ${repoResponse.statusText}`);
  }
  const repoData = await repoResponse.json();

  // Get the first page to check total commits and get a reference commit
  const firstPageUrl = `https://api.github.com/repos/${owner}/${repo}/commits?per_page=${commitsPerPage}&page=${page}`;
  const firstResponse = await fetch(firstPageUrl);

  if (!firstResponse.ok) {
    throw new Error(`Failed to fetch commits: ${firstResponse.statusText}`);
  }

  const firstPageCommits = await firstResponse.json();
  const firstCommitSha =
    firstPageCommits.length > 0 ? firstPageCommits[0].sha : null;

  // Check Link header for pagination info
  const linkHeader = firstResponse.headers.get("Link");
  let lastPage = 1;
  let totalCommitsApprox = firstPageCommits.length;

  if (linkHeader) {
    const lastPageMatch = linkHeader.match(/page=(\d+)>; rel="last"/);
    if (lastPageMatch) {
      lastPage = parseInt(lastPageMatch[1]);
      // Approximate total commits (will be slightly less than actual)
      totalCommitsApprox =
        (lastPage - 1) * commitsPerPage + firstPageCommits.length;
    }
  }

  // If there are multiple pages, fetch the last page to get oldest commits
  if (lastPage > 1) {
    const lastPageUrl = `https://api.github.com/repos/${owner}/${repo}/commits?per_page=${commitsPerPage}&page=${lastPage}`;
    const lastResponse = await fetch(lastPageUrl);

    if (!lastResponse.ok) {
      throw new Error(
        `Failed to fetch oldest commits: ${lastResponse.statusText}`,
      );
    }

    allCommits = await lastResponse.json();
    // Update total commits with actual count from last page
    totalCommitsApprox = (lastPage - 1) * commitsPerPage + allCommits.length;
  } else {
    // If only one page, use the first page data
    allCommits = firstPageCommits;
  }

  // Sort commits by date (oldest first) and take the requested number
  allCommits.sort((a, b) => {
    return (
      new Date(a.commit.committer.date) - new Date(b.commit.committer.date)
    );
  });

  return {
    commits: allCommits.slice(0, perPage),
    repoInfo: repoData,
    firstCommitSha: firstCommitSha,
    totalCommits: totalCommitsApprox,
  };
}

// Display repository information
function displayRepoInfo(repoInfo, lastPageLink) {
  const repoInfoDiv = document.getElementById("repoInfo");
  const lastPageBtn = document.getElementById("lastPageBtn");

  // Update the last page button link
  lastPageBtn.href = lastPageLink;

  repoInfoDiv.innerHTML = `
    <a href="${repoInfo.html_url}" target="_blank">${repoInfo.full_name}</a>
    <span>·</span>
    <span>${repoInfo.stargazers_count.toLocaleString()} stars</span>
  `;
}

// Display commits
function displayCommits(commits) {
  const commitsList = document.getElementById("commitsList");

  commitsList.innerHTML = commits
    .map((commit, index) => {
      const sha = commit.sha.substring(0, 7);
      const message = commit.commit.message.split("\n")[0]; // First line only
      const author = commit.commit.author.name;
      const date = commit.commit.committer.date;
      const commitUrl = commit.html_url;

      const isFirst = index === 0;

      return `
        <a href="${commitUrl}" target="_blank" class="commit-card" data-first="${isFirst}">
          <div class="commit-content">
            <span class="commit-sha">${sha}</span>
            <span class="commit-message">${message}</span>
            <span class="commit-meta">${isFirst ? '<span class="first-commit-badge">First</span>' : ""}${author} · ${getRelativeTime(date)}</span>
          </div>
        </a>
      `;
    })
    .join("");
}

// Show/hide elements
function showElement(id) {
  document.getElementById(id).classList.remove("hidden");
}

function hideElement(id) {
  document.getElementById(id).classList.add("hidden");
}

// Show error message
function showError(message) {
  const errorDiv = document.getElementById("error");
  errorDiv.textContent = message;
  showElement("error");
}

// Main function to find first commit
async function findFirstCommit() {
  const urlInput = document.getElementById("repoUrl");
  const url = urlInput.value.trim();

  // Hide previous results and errors
  hideElement("results");
  hideElement("error");

  if (!url) {
    showError("Please enter a GitHub repository URL");
    return;
  }

  // Parse URL
  const parsed = parseGitHubUrl(url);
  if (!parsed) {
    showError(
      "Invalid GitHub URL. Please use format: https://github.com/owner/repo or owner/repo",
    );
    return;
  }

  const { owner, repo } = parsed;

  try {
    // Fetch oldest commits
    const { commits, repoInfo, firstCommitSha, totalCommits } =
      await fetchOldestCommits(owner, repo, 10);

    if (commits.length === 0) {
      throw new Error("No commits found in this repository");
    }

    // Create link to last page of commits on GitHub
    // GitHub uses: https://github.com/owner/repo/commits/branch?after=SHA+skip_count
    // skip_count = total_commits - 1 - 35 (GitHub shows 35 commits per page)
    const defaultBranch = repoInfo.default_branch;
    let lastPageLink = `https://github.com/${owner}/${repo}/commits/${defaultBranch}`;

    if (totalCommits > 35 && firstCommitSha) {
      const skipCount = totalCommits - 1 - 35;
      lastPageLink = `https://github.com/${owner}/${repo}/commits/${defaultBranch}?after=${firstCommitSha}+${skipCount}`;
    }

    // Display results
    displayRepoInfo(repoInfo, lastPageLink);
    displayCommits(commits);
    showElement("results");
  } catch (error) {
    showError(error.message);
    console.error("Error:", error);
  }
}

// Allow Enter key to trigger search
document.addEventListener("DOMContentLoaded", () => {
  const input = document.getElementById("repoUrl");
  input.addEventListener("keypress", (e) => {
    if (e.key === "Enter") {
      findFirstCommit();
    }
  });
});
