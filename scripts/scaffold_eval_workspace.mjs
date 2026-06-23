#!/usr/bin/env node
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`error: ${message}`);
  process.exit(1);
}

function parseArgs(argv) {
  const args = {
    skillPath: path.join(ROOT, "skill"),
    evalsFile: path.join(ROOT, "evals/evals.json"),
    baseline: "old_skill",
    copySkillSnapshot: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    switch (arg) {
      case "--workspace":
        args.workspace = argv[++index];
        break;
      case "--iteration":
        args.iteration = Number(argv[++index]);
        break;
      case "--skill-path":
        args.skillPath = argv[++index];
        break;
      case "--evals-file":
        args.evalsFile = argv[++index];
        break;
      case "--baseline":
        args.baseline = argv[++index];
        break;
      case "--copy-skill-snapshot":
        args.copySkillSnapshot = true;
        break;
      case "--help":
        args.help = true;
        break;
      default:
        fail(`unknown argument: ${arg}`);
    }
  }
  return args;
}

function usage() {
  console.log(`Scaffold an eval iteration workspace

Usage:
  node scripts/scaffold_eval_workspace.mjs --workspace <dir> --iteration <n> [--skill-path skill] [--copy-skill-snapshot]
`);
}

function slugify(value, fallback) {
  const slug = String(value || fallback)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64)
    .replace(/-+$/g, "");
  return slug || fallback;
}

function readJson(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
}

function copyInputs(files, destination) {
  const copied = [];
  for (const relativeFile of files) {
    const source = path.join(ROOT, relativeFile);
    if (!existsSync(source)) {
      fail(`eval input file does not exist: ${relativeFile}`);
    }
    const target = path.join(destination, relativeFile);
    mkdirSync(path.dirname(target), { recursive: true });
    cpSync(source, target);
    copied.push(target);
  }
  return copied;
}

function runInstruction({ skillPath, prompt, files, outputDir, runLabel }) {
  return [
    "Execute this eval run in a clean agent context.",
    `- Run label: ${runLabel}`,
    skillPath ? `- Skill path: ${skillPath}` : "- Skill path: none; this is the baseline without the skill.",
    `- Task: ${prompt}`,
    `- Input files: ${files.length ? files.join(", ") : "none"}`,
    `- Save outputs to: ${outputDir}`,
    "- After completion, write timing.json with total_tokens and duration_ms.",
    "- Grade assertions into grading.json using concrete evidence.",
    "",
  ].join("\n");
}

export function scaffold(rawArgs) {
  const args = parseArgs(rawArgs);
  if (args.help) {
    usage();
    return null;
  }
  if (!args.workspace || !Number.isInteger(args.iteration)) {
    usage();
    fail("--workspace and --iteration are required");
  }
  if (!["old_skill", "without_skill"].includes(args.baseline)) {
    fail("--baseline must be old_skill or without_skill");
  }

  const evalsFile = path.resolve(args.evalsFile);
  const evalData = readJson(evalsFile);
  if (!Array.isArray(evalData.evals)) {
    fail(`${evalsFile} must contain an evals list`);
  }
  const workspace = path.resolve(args.workspace);
  const iterationDir = path.join(workspace, `iteration-${args.iteration}`);
  const skillPath = path.resolve(args.skillPath);
  mkdirSync(iterationDir, { recursive: true });

  let snapshotPath = null;
  if (args.copySkillSnapshot) {
    snapshotPath = path.join(workspace, "skill-snapshot");
    cpSync(skillPath, snapshotPath, { recursive: true, force: true });
  }

  const created = [];
  for (const item of evalData.evals) {
    const evalId = item.id;
    const slug = slugify(item.name || item.prompt, `eval-${evalId}`);
    const evalDir = path.join(iterationDir, `eval-${evalId}-${slug}`);
    const files = item.files || [];
    if (!Array.isArray(files)) {
      fail(`eval ${evalId} files must be a list`);
    }

    const withSkillOutputs = path.join(evalDir, "with_skill/outputs");
    const baselineOutputs = path.join(evalDir, `${args.baseline}/outputs`);
    const inputsDir = path.join(evalDir, "inputs");
    mkdirSync(withSkillOutputs, { recursive: true });
    mkdirSync(baselineOutputs, { recursive: true });
    const copiedFiles = files.length ? copyInputs(files, inputsDir) : [];

    writeJson(path.join(evalDir, "eval_metadata.json"), {
      skill_name: evalData.skill_name,
      eval_id: evalId,
      eval_name: slug,
      prompt: item.prompt,
      expected_output: item.expected_output,
      files,
      copied_files: copiedFiles,
      assertions: item.assertions || [],
      baseline: args.baseline,
      with_skill_output_dir: withSkillOutputs,
      baseline_output_dir: baselineOutputs,
    });

    writeFileSync(
      path.join(evalDir, "with_skill/run_instructions.md"),
      runInstruction({
        skillPath,
        prompt: item.prompt || "",
        files: copiedFiles,
        outputDir: withSkillOutputs,
        runLabel: "with_skill",
      }),
    );
    const baselineSkillPath = args.baseline === "old_skill" && snapshotPath ? snapshotPath : null;
    writeFileSync(
      path.join(evalDir, `${args.baseline}/run_instructions.md`),
      runInstruction({
        skillPath: baselineSkillPath,
        prompt: item.prompt || "",
        files: copiedFiles,
        outputDir: baselineOutputs,
        runLabel: args.baseline,
      }),
    );
    created.push(evalDir);
  }

  const summary = {
    workspace,
    iteration_dir: iterationDir,
    skill_snapshot: snapshotPath,
    baseline: args.baseline,
    eval_count: created.length,
    eval_dirs: created,
  };
  console.log(JSON.stringify(summary, null, 2));
  return summary;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  scaffold(process.argv.slice(2));
}
