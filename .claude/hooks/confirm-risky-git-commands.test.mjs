// Tests for confirm-risky-git-commands.mjs: node --test .claude/hooks/confirm-risky-git-commands.test.mjs
// Each case runs the hook the way Claude Code does, as a process with the hook's JSON on stdin,
// inside a scratch repository whose main and feature branches track a local bare remote.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const hook = path.join(path.dirname(fileURLToPath(import.meta.url)), "confirm-risky-git-commands.mjs");
const gitEnvironment = { ...process.env, GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: "1" };
let scratch;
let repository;

function git(...args) {
  return execFileSync("git", args, { cwd: repository, env: gitEnvironment, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
}

function decide(command, cwd = repository) {
  const input = JSON.stringify({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command }, cwd });
  const output = execFileSync(process.execPath, [hook], { input, env: gitEnvironment, encoding: "utf8" });
  return output === "" ? null : JSON.parse(output).hookSpecificOutput;
}

function assertAsks(command, reason, cwd) {
  const decision = decide(command, cwd);
  assert.equal(decision?.permissionDecision, "ask", `expected a confirmation for: ${command}`);
  if (reason) {
    assert.match(decision.permissionDecisionReason, reason);
  }
}

function assertLeavesToRules(command, cwd) {
  assert.equal(decide(command, cwd), null, `expected no decision for: ${command}`);
}

before(() => {
  scratch = mkdtempSync(path.join(os.tmpdir(), "confirm-risky-git-commands-"));
  repository = path.join(scratch, "work");
  execFileSync("git", ["init", "-q", "--bare", path.join(scratch, "remote.git")], { env: gitEnvironment });
  execFileSync("git", ["init", "-q", "-b", "main", repository], { env: gitEnvironment });
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-q", "--allow-empty", "-m", "Start");
  git("remote", "add", "origin", path.join(scratch, "remote.git"));
  git("push", "-q", "-u", "origin", "main");
  git("tag", "v1");
  git("switch", "-q", "-c", "feature/x");
  git("push", "-q", "-u", "origin", "feature/x");
});

after(() => rmSync(scratch, { recursive: true, force: true }));

describe("on a feature branch", () => {
  before(() => git("switch", "-q", "feature/x"));

  test("pushes of the feature branch are left to the permission rules", () => {
    assertLeavesToRules("git push");
    assertLeavesToRules("git push -u origin feature/x");
    assertLeavesToRules("git push origin HEAD");
    assertLeavesToRules("git push --set-upstream origin HEAD:refs/heads/feature/x");
    assertLeavesToRules('git push -u origin "$(git branch --show-current)"');
    assertLeavesToRules("git push -q -u origin feature/x 2>&1 | tail -3");
  });

  test("pushes to main, to a release line's branch, or to develop or master ask", () => {
    assertAsks("git push origin main", /pushes to main/);
    assertAsks("git push origin HEAD:main", /pushes to main/);
    assertAsks("git push origin feature/x main", /pushes to main/);
    assertAsks("git push --dry-run origin HEAD:main", /pushes to main/);
    assertAsks("git push origin HEAD:release/1.2", /pushes to release\/1\.2/);
    assertAsks("git push origin feature/x:refs/heads/release/10.0", /pushes to release\/10\.0/);
    // Gone since main took over: a clone that still has them would bring them back.
    assertAsks("git push origin HEAD:develop", /pushes to develop/);
    assertAsks("git push origin feature/x:refs/heads/master", /pushes to master/);
    assertLeavesToRules("git push origin HEAD:release/notes");
    assertLeavesToRules("git push origin HEAD:feature/release-1.2");
  });

  test("force pushes, deletions, tags and every-branch pushes ask", () => {
    assertAsks("git push --force origin feature/x", /force-pushes/);
    assertAsks("git push origin feature/x --force-with-lease", /force-pushes/);
    assertAsks("git push -uf origin feature/x", /force-pushes/);
    assertAsks("git push origin +feature/x", /force-pushes/);
    assertAsks("git push origin --delete feature/x", /deletes the remote feature\/x/);
    assertAsks("git push origin :feature/x", /deletes the remote feature\/x/);
    assertAsks("git push --tags", /pushes tags/);
    assertAsks("git push --follow-tags", /tags along/);
    assertAsks("git push origin v1", /the tag v1/);
    assertAsks("git push origin v1:release", /the tag release/);
    assertAsks("git push origin refs/tags/v2", /the tag v2/);
    assertAsks("git push --all", /every branch/);
    assertAsks("git push --mirror", /mirrors/);
    assertAsks("git push --prune origin feature/x", /--prune/);
    assertAsks("git push origin 'refs/heads/*:refs/heads/*'", /every ref matching/);
  });

  test("a push target the hook cannot resolve asks", () => {
    assertAsks('git push origin "$BRANCH"', /cannot resolve/);
  });

  test("the push is found wherever it sits in the command", () => {
    assertAsks("git add -A && git commit -q -m Fix && git push origin main", /pushes to main/);
    assertAsks("timeout 60 git push origin main", /pushes to main/);
    assertAsks("GIT_TRACE=0 git -c core.askpass=true push origin main", /pushes to main/);
    assertAsks('bash -c "git push origin main"', /pushes to main/);
    assertAsks("(cd . && git push origin main)", /pushes to main/);
    const commitWithHeredoc = 'git commit -q -m "$(cat <<\'EOF\'\nQuote " in the body\nEOF\n)" && git push origin ';
    assertLeavesToRules(`${commitWithHeredoc}feature/x`);
    assertAsks(`${commitWithHeredoc}main`, /pushes to main/);
  });

  test("text that only mentions a push is not one", () => {
    assertLeavesToRules('echo "git push origin main"');
    assertLeavesToRules("grep -rn 'push origin main' docs");
    assertLeavesToRules("git log --oneline origin/main..HEAD # then git push origin main");
    assertLeavesToRules("cat <<'EOF'\ngit push origin main\nEOF");
  });

  test("push.default=matching and upstream ask when they reach main", () => {
    assertAsks("git -c push.default=matching push", /matching/);
    git("switch", "-q", "-c", "feature/tracks-main", "--track", "origin/main");
    try {
      assertAsks("git -c push.default=upstream push", /pushes to main/);
      assertLeavesToRules("git push");
    } finally {
      git("switch", "-q", "feature/x");
    }
  });
});

describe("on main", () => {
  before(() => git("switch", "-q", "main"));
  after(() => git("switch", "-q", "feature/x"));

  test("a push without a refspec asks", () => {
    assertAsks("git push", /pushes to main/);
    assertAsks("git push origin", /pushes to main/);
    assertAsks("git push -u origin HEAD", /pushes to main/);
  });

  test("the directory is followed through cd and git -C", () => {
    const elsewhere = os.homedir();
    assertAsks(`cd ${repository} && git push`, /pushes to main/, elsewhere);
    assertAsks(`git -C ${repository} push`, /pushes to main/, elsewhere);
  });

  test("pushing another branch from main is left to the rules", () => {
    assertLeavesToRules("git push origin feature/x");
  });
});

describe("git reset", () => {
  test("a reset that discards changes asks, wherever --hard stands", () => {
    assertAsks("git reset -q --hard HEAD", /git reset --hard/);
    assertAsks("git reset HEAD~1 --merge", /git reset --merge/);
  });

  test("resets that keep the changes are left to the rules", () => {
    assertLeavesToRules("git reset -q --soft HEAD~1");
    assertLeavesToRules("git reset -q HEAD -- README.md");
    assertLeavesToRules("git reset");
  });
});

describe("gh api", () => {
  test("merges and branch changes ask", () => {
    assertAsks("gh api -X PUT repos/eschgi/gallery/pulls/12/merge", /merges a pull request/);
    assertAsks("gh api --method POST repos/eschgi/gallery/merges -f base=main -f head=feature/x", /merges a branch/);
    assertAsks("gh api -X PATCH repos/eschgi/gallery/git/refs/heads/main -f sha=abc", /branch or tag/);
    assertAsks("gh api -X PUT repos/eschgi/gallery/contents/README.md -f message=x -f content=eA==", /contents API/);
    assertAsks("gh api -X PATCH repos/eschgi/gallery -f default_branch=feature/x", /repository's settings/);
    assertAsks(
      "gh api graphql -f query='mutation { mergePullRequest(input: {pullRequestId: \"x\"}) { clientMutationId } }'",
      /GraphQL/,
    );
  });

  test("reads, comments and labels are left to the rules", () => {
    assertLeavesToRules("gh api repos/eschgi/gallery/pulls/12");
    assertLeavesToRules("gh api repos/eschgi/gallery/git/refs/heads/main");
    assertLeavesToRules("gh api repos/eschgi/gallery/issues/12/comments -f body=Done");
    assertLeavesToRules("gh api graphql -f query='query { viewer { login } }'");
  });
});
