// Reads public GitHub data for config.username and saves it to profile/data/github.json.
// Needs GITHUB_TOKEN. Without it, prints a message and exits 0; render.mjs then uses sample data.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const config = JSON.parse(await readFile(join(here, "config.json"), "utf8"));
const token = process.env.GITHUB_TOKEN;

if (!token) {
  console.log("GITHUB_TOKEN is not set, so nothing was fetched. Cards will use sample data.");
  process.exit(0);
}

const query = `
query ($login: String!) {
  user(login: $login) {
    followers { totalCount }
    pullRequests(first: 1) { totalCount }
    issues(first: 1) { totalCount }
    repositories(ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false, first: 100,
                 orderBy: { field: STARGAZERS, direction: DESC }) {
      totalCount
      nodes {
        name
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: {
    Authorization: `bearer ${token}`,
    "Content-Type": "application/json",
    "User-Agent": "profile-cards",
  },
  body: JSON.stringify({ query, variables: { login: config.username } }),
});
if (!res.ok) throw new Error(`GitHub GraphQL request failed: HTTP ${res.status}`);

const { data, errors } = await res.json();
if (errors?.length || !data?.user) {
  throw new Error(`GitHub GraphQL returned errors: ${JSON.stringify(errors ?? "no user")}`);
}

const u = data.user;
const repos = u.repositories.nodes;
const languages = {};
for (const repo of repos) {
  for (const edge of repo.languages.edges) {
    const entry = languages[edge.node.name] ?? { size: 0, color: edge.node.color };
    entry.size += edge.size;
    languages[edge.node.name] = entry;
  }
}

const cal = u.contributionsCollection.contributionCalendar;
const payload = {
  fetchedAt: new Date().toISOString(),
  username: config.username,
  followers: u.followers.totalCount,
  commits: u.contributionsCollection.totalCommitContributions,
  pullRequests: u.pullRequests.totalCount,
  issues: u.issues.totalCount,
  stars: repos.reduce((sum, r) => sum + r.stargazerCount, 0),
  repos: u.repositories.totalCount,
  reposCountedForStars: repos.length,
  contributionTotal: cal.totalContributions,
  languages,
  calendar: cal.weeks.flatMap((w) =>
    w.contributionDays.map((d) => ({ date: d.date, count: d.contributionCount }))
  ),
};

await mkdir(join(here, "data"), { recursive: true });
await writeFile(join(here, "data", "github.json"), JSON.stringify(payload, null, 2) + "\n");
console.log(`Saved profile/data/github.json (${payload.calendar.length} days, ${repos.length} repos).`);
