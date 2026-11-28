#!/usr/bin/env node
// Claude Code PreToolUse hook for the Bash tool. It asks you to confirm a command that pushes to
// main or a release line's branch (or to develop or master, which would bring them back),
// force-pushes, deletes a remote ref, pushes tags or every branch, merges
// or moves branches through `gh api`, or discards uncommitted changes with `git reset --hard` in
// a form the deny rule misses (`git reset -q --hard`). Every other command it leaves to the
// permission rules in .claude/settings.json, which let Claude push its feature branches unasked.
//
// It reads the hook's JSON on stdin and prints an "ask" decision, or nothing.
// Tests: node --test .claude/hooks/confirm-risky-git-commands.test.mjs

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

// main, the one long-lived branch, and a release line's branch, from which a hotfix is released (release/1.2). develop
// and master are gone since main took over; a clone that still has them would bring them back with a push.
export const protectedBranches = ["main", "develop", "master"];
const releaseLineBranch = /^release\/\d+\.\d+$/;

export function isProtectedBranch(branch) {
  return protectedBranches.includes(branch) || releaseLineBranch.test(branch);
}

const controlOperators = ["&&", "||", ";;", ";", "|&", "|", "&", "\n"];
const currentBranchSubstitutions = [
  "$(git branch --show-current)",
  "$(git rev-parse --abbrev-ref HEAD)",
  "$(git symbolic-ref --short HEAD)",
];
const githubMutations =
  /\b(mergePullRequest|enablePullRequestAutoMerge|mergeBranch|updateRefs?|deleteRef|createRef|createCommitOnBranch|updateBranchProtectionRule|deleteBranchProtectionRule)\b/;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Splits a shell command into its simple commands on the control operators that stand outside
 * quotes and command substitutions, leaving comments and heredoc bodies out.
 */
export function splitShellCommands(command) {
  const commands = [];
  const contexts = [];
  const heredocDelimiters = [];
  let current = "";
  let index = 0;
  while (index < command.length) {
    const context = contexts.at(-1);
    const character = command[index];
    if (context === "'") {
      current += character;
      if (character === "'") {
        contexts.pop();
      }
      index += 1;
      continue;
    }
    if (character === "\\" && index + 1 < command.length) {
      current += command.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (context === '"' || context === "`") {
      if (character === context) {
        contexts.pop();
      } else if (command.startsWith("$(", index)) {
        contexts.push("$(");
        current += "$(";
        index += 2;
        continue;
      }
      current += character;
      index += 1;
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      contexts.push(character);
      current += character;
      index += 1;
      continue;
    }
    if (command.startsWith("$(", index)) {
      contexts.push("$(");
      current += "$(";
      index += 2;
      continue;
    }
    if (context === "$(" && (character === "(" || character === ")")) {
      if (character === "(") {
        contexts.push("$(");
      } else {
        contexts.pop();
      }
      current += character;
      index += 1;
      continue;
    }
    if (character === "#" && (current === "" || /\s$/.test(current))) {
      const end = command.indexOf("\n", index);
      index = end === -1 ? command.length : end;
      continue;
    }
    if (command.startsWith("<<", index) && !command.startsWith("<<<", index)) {
      const heredoc = /^<<-?[ \t]*(['"]?)([\w.-]+)\1/.exec(command.slice(index));
      if (heredoc) {
        heredocDelimiters.push(heredoc[2]);
        current += heredoc[0];
        index += heredoc[0].length;
        continue;
      }
    }
    if (character === "\n" && heredocDelimiters.length > 0) {
      let rest = command.slice(index + 1);
      for (const delimiter of heredocDelimiters.splice(0)) {
        const end = new RegExp(`^[\\t ]*${escapeRegExp(delimiter)}[\\t ]*$`, "m").exec(rest);
        rest = end ? rest.slice(end.index + end[0].length) : "";
      }
      index = command.length - rest.length;
      if (contexts.length === 0) {
        commands.push(current);
        current = "";
      }
      continue;
    }
    if (contexts.length === 0) {
      const operator = controlOperators.find((candidate) => command.startsWith(candidate, index));
      const isRedirection =
        operator === "&" && (command[index - 1] === ">" || command[index - 1] === "<" || command[index + 1] === ">");
      if (operator && !isRedirection) {
        commands.push(current);
        current = "";
        index += operator.length;
        continue;
      }
    }
    current += character;
    index += 1;
  }
  commands.push(current);
  return commands.map((text) => text.trim()).filter((text) => text.length > 0);
}

/**
 * Splits a simple command into its words without their quotes. A word that expands a variable or
 * a command substitution is marked dynamic, because its value is only known when the shell runs.
 */
export function shellWords(text) {
  const words = [];
  const contexts = [];
  let word = null;
  const append = (value, dynamic = false) => {
    word ??= { text: "", dynamic: false };
    word.text += value;
    word.dynamic ||= dynamic;
  };
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index];
    const context = contexts.at(-1);
    if (context === "'") {
      if (character === "'") {
        contexts.pop();
      } else {
        append(character);
      }
      continue;
    }
    if (context === "$(" || context === "`") {
      append(character, true);
      if (context === "`" && character === "`") {
        contexts.pop();
      } else if (context === "$(" && character === "(") {
        contexts.push("$(");
      } else if (context === "$(" && character === ")") {
        contexts.pop();
      }
      continue;
    }
    if (character === "\\" && index + 1 < text.length) {
      if (context === '"' && !'"\\$`\n'.includes(text[index + 1])) {
        append(character);
      }
      append(text[index + 1]);
      index += 1;
      continue;
    }
    if (text.startsWith("$(", index)) {
      contexts.push("$(");
      append("$(", true);
      index += 1;
      continue;
    }
    if (character === "`") {
      contexts.push("`");
      append(character, true);
      continue;
    }
    if (context === '"') {
      if (character === '"') {
        contexts.pop();
      } else {
        append(character, character === "$");
      }
      continue;
    }
    if (/\s/.test(character)) {
      if (word) {
        words.push(word);
        word = null;
      }
      continue;
    }
    if (character === "'" || character === '"') {
      contexts.push(character);
      append("");
      continue;
    }
    append(character, character === "$");
  }
  if (word) {
    words.push(word);
  }
  return words;
}

/** Drops redirections, leading variable assignments and wrappers such as timeout or env. */
function commandWords(words) {
  const kept = [];
  for (let index = 0; index < words.length; index += 1) {
    const text = words[index].text;
    if (/^(\d*|&)>>?$|^\d*<<?<?$/.test(text)) {
      index += 1;
    } else if (!/^(\d*|&)>>?\S|^\d*<\S/.test(text)) {
      kept.push(words[index]);
    }
  }
  let rest = kept;
  while (rest.length > 0) {
    const first = rest[0].text;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(first)) {
      rest = rest.slice(1);
    } else if (["command", "builtin", "exec", "nohup", "time", "sudo"].includes(first)) {
      rest = rest.slice(1);
    } else if (first === "env") {
      rest = rest.slice(1);
      while (rest.length > 0 && (rest[0].text.startsWith("-") || rest[0].text.includes("="))) {
        rest = rest.slice(1);
      }
    } else if (first === "nice") {
      rest = rest.slice(rest[1]?.text === "-n" ? 3 : /^-\d+$/.test(rest[1]?.text ?? "") ? 2 : 1);
    } else if (first === "timeout") {
      rest = rest.slice(1);
      while (rest.length > 0 && rest[0].text.startsWith("-")) {
        const option = rest[0].text;
        rest = rest.slice(["-s", "--signal", "-k", "--kill-after"].includes(option) ? 2 : 1);
      }
      rest = rest.slice(1);
    } else {
      break;
    }
  }
  return rest;
}

function resolveDirectory(base, target) {
  const expanded = target === "~" ? os.homedir() : target.replace(/^~(?=[/\\])/, os.homedir());
  if (path.isAbsolute(expanded)) {
    return expanded;
  }
  return base === null ? null : path.resolve(base, expanded);
}

function runGit(location, args) {
  if (location.directory === null) {
    return null;
  }
  try {
    return execFileSync("git", [...location.options, ...args], {
      cwd: location.directory,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
    }).trim();
  } catch {
    return null;
  }
}

function readGitConfig(location) {
  const values = new Map();
  for (const entry of (runGit(location, ["config", "--list", "-z"]) ?? "").split("\0")) {
    const separator = entry.indexOf("\n");
    if (separator > 0) {
      const key = entry.slice(0, separator);
      values.set(key, [...(values.get(key) ?? []), entry.slice(separator + 1)]);
    }
  }
  return {
    get: (key) => values.get(key)?.at(-1),
    getAll: (key) => values.get(key) ?? [],
  };
}

function currentBranch(location) {
  return runGit(location, ["symbolic-ref", "--quiet", "--short", "HEAD"]);
}

function refExists(location, ref) {
  return runGit(location, ["rev-parse", "--verify", "--quiet", ref]) !== null;
}

/** Says what a refspec updates on the remote: a branch, a tag, another ref, or a deletion. */
function refspecRisks(refspec, location) {
  const risks = [];
  let text = refspec;
  if (text.startsWith("+")) {
    risks.push("force-pushes");
    text = text.slice(1);
  }
  if (text.includes("*")) {
    return [...risks, `pushes every ref matching ${text}`];
  }
  const colon = text.indexOf(":");
  const source = colon >= 0 ? text.slice(0, colon) : text;
  if (colon >= 0 && source === "") {
    return [...risks, `deletes the remote ${text.slice(1)}`];
  }
  let destination = colon >= 0 && text.slice(colon + 1) !== "" ? text.slice(colon + 1) : source;
  if (destination === "HEAD" || destination === "@") {
    destination = currentBranch(location);
    if (destination === null) {
      return refExists(location, "HEAD") ? risks : [...risks, "pushes a branch the hook cannot determine"];
    }
  }
  if (destination.startsWith("refs/tags/")) {
    return [...risks, `pushes the tag ${destination.slice("refs/tags/".length)}`];
  }
  if (destination.startsWith("refs/") && !destination.startsWith("refs/heads/")) {
    return [...risks, `updates ${destination}`];
  }
  const sourceIsTag =
    !source.startsWith("refs/") &&
    source !== "HEAD" &&
    source !== "@" &&
    refExists(location, `refs/tags/${source}`) &&
    !refExists(location, `refs/heads/${source}`);
  if (sourceIsTag && !destination.startsWith("refs/heads/")) {
    return [...risks, `pushes the tag ${destination}`];
  }
  const branch = destination.replace(/^refs\/heads\//, "");
  if (isProtectedBranch(branch)) {
    risks.push(`pushes to ${branch}`);
  }
  return risks;
}

function pushRisks(args, location) {
  const risks = [];
  const positional = [];
  let repositoryOption = null;
  let deletes = false;
  let pushesTags = false;
  let pushesEveryBranch = false;
  for (let index = 0; index < args.length; index += 1) {
    const { text } = args[index];
    if (text === "--") {
      positional.push(...args.slice(index + 1));
      break;
    }
    if (text.startsWith("--")) {
      const [name, value] = text.includes("=") ? [text.slice(0, text.indexOf("=")), text.slice(text.indexOf("=") + 1)] : [text, undefined];
      if (name === "--all" || name === "--branches") {
        pushesEveryBranch = true;
        risks.push("pushes every branch");
      } else if (name === "--mirror") {
        pushesEveryBranch = true;
        risks.push("mirrors every ref");
      } else if (name === "--tags") {
        pushesTags = true;
        risks.push("pushes tags");
      } else if (name === "--follow-tags") {
        risks.push("pushes tags along with the commits");
      } else if (name === "--delete") {
        deletes = true;
      } else if (name === "--prune") {
        risks.push("can delete remote branches (--prune)");
      } else if (name === "--force" || name === "--force-with-lease" || name === "--force-if-includes") {
        risks.push("force-pushes");
      } else if (name === "--repo") {
        repositoryOption = value ?? args[index + 1]?.text ?? null;
        index += value === undefined ? 1 : 0;
      } else if (["--receive-pack", "--exec", "--push-option"].includes(name) && value === undefined) {
        index += 1;
      }
      continue;
    }
    if (text.startsWith("-") && text.length > 1) {
      for (let position = 1; position < text.length; position += 1) {
        if (text[position] === "f") {
          risks.push("force-pushes");
        } else if (text[position] === "d") {
          deletes = true;
        } else if (text[position] === "o") {
          index += position === text.length - 1 ? 1 : 0;
          break;
        }
      }
      continue;
    }
    positional.push(args[index]);
  }
  const [repository, ...refspecs] = positional;
  if (deletes) {
    const names = refspecs.map((refspec) => refspec.text).join(", ");
    return [...risks, `deletes the remote ${names || "refs"}`];
  }
  for (const refspec of refspecs) {
    if (currentBranchSubstitutions.includes(refspec.text)) {
      risks.push(...refspecRisks("HEAD", location));
    } else if (refspec.dynamic) {
      risks.push(`pushes ${refspec.text}, which the hook cannot resolve`);
    } else {
      risks.push(...refspecRisks(refspec.text, location));
    }
  }
  if (refspecs.length > 0 || pushesEveryBranch || pushesTags) {
    return risks;
  }
  // Without a refspec, git pushes what remote.<name>.push or push.default says for the current branch.
  const branch = currentBranch(location);
  if (branch === null) {
    return refExists(location, "HEAD") ? risks : [...risks, "pushes a branch the hook cannot determine"];
  }
  const config = readGitConfig(location);
  const remote =
    repository?.text ??
    repositoryOption ??
    config.get(`branch.${branch}.pushremote`) ??
    config.get("remote.pushdefault") ??
    config.get(`branch.${branch}.remote`) ??
    "origin";
  const configuredRefspecs = config.getAll(`remote.${remote}.push`);
  if (configuredRefspecs.length > 0) {
    return [...risks, ...configuredRefspecs.flatMap((refspec) => refspecRisks(refspec, location))];
  }
  const mode = config.get("push.default") ?? "simple";
  if (mode === "matching") {
    return [...risks, "pushes every branch that also exists on the remote (push.default=matching)"];
  }
  const destinations = mode === "nothing" ? [] : [branch];
  if (mode === "upstream" || mode === "tracking") {
    destinations.push((config.get(`branch.${branch}.merge`) ?? "").replace(/^refs\/heads\//, ""));
  }
  for (const destination of new Set(destinations)) {
    if (isProtectedBranch(destination)) {
      risks.push(`pushes to ${destination}`);
    }
  }
  return risks;
}

function gitRisks(args, directory) {
  const location = { directory, options: [] };
  let index = 0;
  while (index < args.length && args[index].text.startsWith("-")) {
    const option = args[index].text;
    if (option === "-C") {
      const target = args[index + 1];
      location.directory = !target || target.dynamic ? null : resolveDirectory(location.directory, target.text);
      index += 2;
    } else if (["-c", "--git-dir", "--work-tree"].includes(option)) {
      location.options.push(option, args[index + 1]?.text ?? "");
      index += 2;
    } else if (["--namespace", "--config-env", "--super-prefix"].includes(option)) {
      index += 2;
    } else {
      if (option.startsWith("--git-dir=") || option.startsWith("--work-tree=")) {
        location.options.push(option);
      }
      index += 1;
    }
  }
  const subcommand = args[index]?.text;
  if (subcommand === "push") {
    return pushRisks(args.slice(index + 1), location);
  }
  if (subcommand === "reset") {
    const discarding = args.slice(index + 1).find((word) => word.text === "--hard" || word.text === "--merge");
    return discarding ? [`discards uncommitted changes (git reset ${discarding.text})`] : [];
  }
  return [];
}

function readGraphqlQuery(field, directory) {
  const value = field.slice(field.indexOf("=") + 1);
  if (!value.startsWith("@")) {
    return value;
  }
  try {
    return readFileSync(path.resolve(directory ?? ".", value.slice(1)), "utf8");
  } catch {
    return null;
  }
}

function githubApiRisks(args, directory) {
  let method = null;
  let endpoint = null;
  let sendsBody = false;
  const fields = [];
  for (let index = 0; index < args.length; index += 1) {
    const { text } = args[index];
    if (text === "-X" || text === "--method") {
      method = (args[index + 1]?.text ?? "").toUpperCase();
      index += 1;
    } else if (text.startsWith("--method=") || /^-X\w/.test(text)) {
      method = text.replace(/^(--method=|-X)/, "").toUpperCase();
    } else if (["-f", "-F", "--field", "--raw-field"].includes(text)) {
      sendsBody = true;
      fields.push(args[index + 1]?.text ?? "");
      index += 1;
    } else if (text.startsWith("--field=") || text.startsWith("--raw-field=")) {
      sendsBody = true;
      fields.push(text.slice(text.indexOf("=") + 1));
    } else if (text === "--input") {
      sendsBody = true;
      index += 1;
    } else if (["-H", "--header", "-q", "--jq", "-t", "--template", "--hostname", "--cache", "-p", "--preview"].includes(text)) {
      index += 1;
    } else if (!text.startsWith("-")) {
      endpoint ??= text;
    }
  }
  if (endpoint === null || (method ?? (sendsBody ? "POST" : "GET")) === "GET") {
    return [];
  }
  const route = endpoint.replace(/^\/+/, "").replace(/\?.*$/, "");
  if (route === "graphql") {
    const queries = fields.filter((field) => field.startsWith("query=")).map((field) => readGraphqlQuery(field, directory));
    if (queries.includes(null)) {
      return ["sends a GraphQL query the hook cannot read"];
    }
    return queries.some((query) => githubMutations.test(query)) ? ["merges or moves branches through the GitHub GraphQL API"] : [];
  }
  if (/\/pulls\/\d+\/merge$/.test(route)) {
    return ["merges a pull request through gh api"];
  }
  if (/\/merges$/.test(route)) {
    return ["merges a branch through gh api"];
  }
  if (/\/git\/refs(\/|$)/.test(route)) {
    return ["changes a branch or tag through gh api"];
  }
  if (/\/branches\/[^/]+\/(protection|rename)/.test(route)) {
    return ["changes a branch's protection or name through gh api"];
  }
  if (/\/contents\//.test(route)) {
    return ["commits through GitHub's contents API"];
  }
  if (/^repos\/[^/]+\/[^/]+\/?$/.test(route)) {
    return ["changes the repository's settings through gh api"];
  }
  return [];
}

/** Lists what in the command needs confirmation; an empty list leaves it to the permission rules. */
export function findRisks(command, workingDirectory, depth = 0) {
  const risks = [];
  let directory = workingDirectory;
  for (const simpleCommand of splitShellCommands(command)) {
    const words = commandWords(shellWords(simpleCommand.replace(/^[({\s]+/, "").replace(/[)}\s]+$/, "")));
    if (words.length === 0) {
      continue;
    }
    const program = path.basename(words[0].text).toLowerCase().replace(/\.exe$/, "");
    const args = words.slice(1);
    if (program === "cd" || program === "pushd") {
      const target = args.find((word) => !word.text.startsWith("-"));
      directory = target === undefined ? os.homedir() : target.dynamic ? null : resolveDirectory(directory, target.text);
    } else if (["bash", "sh", "zsh"].includes(program) && depth < 3) {
      const scriptIndex = args.findIndex((word) => /^-[a-z]*c[a-z]*$/.test(word.text)) + 1;
      if (scriptIndex > 0 && scriptIndex < args.length) {
        risks.push(...findRisks(args[scriptIndex].text, directory, depth + 1));
      }
    } else if (program === "eval" && depth < 3) {
      risks.push(...findRisks(args.map((word) => word.text).join(" "), directory, depth + 1));
    } else if (program === "git") {
      risks.push(...gitRisks(args, directory));
    } else if (program === "gh" && args[0]?.text === "api") {
      risks.push(...githubApiRisks(args.slice(1), directory));
    }
  }
  return [...new Set(risks)];
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") {
    return;
  }
  let risks;
  try {
    risks = findRisks(command, input.cwd ?? process.cwd());
  } catch (error) {
    risks = /\b(push|merge|refs)\b/.test(command) ? [`could not be checked (${error.message})`] : [];
  }
  if (risks.length > 0) {
    const decision = {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "ask",
        permissionDecisionReason: `Needs your confirmation: it ${risks.join("; it ")}.`,
      },
    };
    process.stdout.write(JSON.stringify(decision));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
