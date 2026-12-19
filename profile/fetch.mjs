import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROFILE_DIR = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = path.join(PROFILE_DIR, 'config.json');
const OUTPUT_PATH = path.join(PROFILE_DIR, 'data', 'github.json');

const QUERY = `
  query ProfileData($login: String!) {
    user(login: $login) {
      login
      name
      url
      followers {
        totalCount
      }
      repositories(
        privacy: PUBLIC
        ownerAffiliations: OWNER
        isFork: false
        first: 100
        orderBy: { field: STARGAZERS, direction: DESC }
      ) {
        totalCount
        nodes {
          name
          url
          description
          stargazerCount
          primaryLanguage {
            name
          }
          languages(first: 25, orderBy: { field: SIZE, direction: DESC }) {
            edges {
              size
              node {
                name
              }
            }
          }
        }
      }
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks {
            contributionDays {
              date
              contributionCount
            }
          }
        }
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        totalPullRequestReviewContributions
        restrictedContributionsCount
      }
    }
  }
`;

async function main() {
  const token = process.env.GITHUB_TOKEN?.trim();
  if (!token) {
    console.log('GITHUB_TOKEN is not set. Skipping the GitHub fetch; render.mjs will use sample data.');
    return;
  }

  const config = JSON.parse(await fs.readFile(CONFIG_PATH, 'utf8'));
  if (!config.username) {
    throw new Error('profile/config.json is missing "username".');
  }

  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'User-Agent': 'nexinsx-profile-cards',
    },
    body: JSON.stringify({ query: QUERY, variables: { login: config.username } }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GitHub GraphQL request failed (${response.status}): ${body.slice(0, 300)}`);
  }

  const payload = await response.json();
  if (payload.errors?.length) {
    throw new Error(`GitHub GraphQL errors: ${payload.errors.map((error) => error.message).join('; ')}`);
  }

  const user = payload.data?.user;
  if (!user) {
    throw new Error(`GitHub user "${config.username}" was not found or is not public.`);
  }

  const calendar = user.contributionsCollection.contributionCalendar;
  const repositories = user.repositories.nodes ?? [];

  const languageTotals = new Map();
  let stars = 0;
  for (const repo of repositories) {
    stars += repo.stargazerCount ?? 0;
    for (const edge of repo.languages?.edges ?? []) {
      const name = edge.node?.name;
      if (!name) continue;
      languageTotals.set(name, (languageTotals.get(name) ?? 0) + (edge.size ?? 0));
    }
  }

  const data = {
    source: 'github',
    fetchedAt: new Date().toISOString(),
    login: user.login,
    name: user.name ?? null,
    profileUrl: user.url ?? null,
    stats: {
      commits: user.contributionsCollection.totalCommitContributions ?? 0,
      prs: user.contributionsCollection.totalPullRequestContributions ?? 0,
      issues: user.contributionsCollection.totalIssueContributions ?? 0,
      stars,
      repos: user.repositories.totalCount ?? repositories.length,
      followers: user.followers?.totalCount ?? 0,
      totalContributions: calendar.totalContributions ?? 0,
      reviews: user.contributionsCollection.totalPullRequestReviewContributions ?? 0,
    },
    calendar: {
      totalContributions: calendar.totalContributions ?? 0,
      weeks: calendar.weeks.map((week) => ({
        contributionDays: week.contributionDays.map((day) => ({
          date: day.date,
          contributionCount: day.contributionCount,
        })),
      })),
    },
    languages: [...languageTotals.entries()]
      .map(([name, size]) => ({ name, size }))
      .sort((a, b) => b.size - a.size),
    repositories: repositories.map((repo) => ({
      name: repo.name,
      url: repo.url,
      description: repo.description ?? null,
      stars: repo.stargazerCount ?? 0,
      language: repo.primaryLanguage?.name ?? null,
    })),
  };

  await fs.mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  await fs.writeFile(OUTPUT_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf8');

  console.log(
    `Saved GitHub data for ${data.login} to profile/data/github.json ` +
      `(${data.stats.commits} commits, ${data.stats.prs} PRs, ${data.stats.issues} issues, ` +
      `${data.stats.stars} stars, ${data.stats.repos} repos, ${data.languages.length} languages).`,
  );
}

main().catch((error) => {
  console.error(`Fetch failed: ${error.message}`);
  process.exitCode = 1;
});
