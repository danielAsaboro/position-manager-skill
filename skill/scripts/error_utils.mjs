export class SkillCliError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "SkillCliError";
    this.code = options.code || "SKILL_CLI_ERROR";
    this.remediation = options.remediation || "Review the command inputs and retry with corrected data.";
    this.details = options.details || undefined;
    this.exitCode = options.exitCode || 1;
  }
}

export function userInputError(message, details) {
  return new SkillCliError(message, {
    code: "INVALID_ARGUMENTS",
    remediation: "Run the command with --help, then retry with the required arguments.",
    details,
    exitCode: 2,
  });
}

export function missingInputError(message, details) {
  return new SkillCliError(message, {
    code: "MISSING_INPUT",
    remediation: "Provide the missing public identifier or input file, then retry. Do not use private keys.",
    details,
    exitCode: 2,
  });
}

export function unsupportedProtocolError(protocol, supportedProtocols) {
  return new SkillCliError(`Unsupported protocol: ${protocol || "missing"}`, {
    code: "UNSUPPORTED_PROTOCOL",
    remediation: `Use one of: ${supportedProtocols.join(", ")}.`,
    details: { protocol, supported_protocols: supportedProtocols },
    exitCode: 2,
  });
}

export function rpcError(message, details) {
  return new SkillCliError(message, {
    code: "RPC_REQUEST_FAILED",
    remediation:
      "Check the RPC URL, network access, commitment, and local simulator health. Keep the workflow read-only and report this blocker to the user.",
    details,
    exitCode: 1,
  });
}

export function dependencyError(message, details) {
  return new SkillCliError(message, {
    code: "DEPENDENCY_UNAVAILABLE",
    remediation: "Run npm install in the skill directory, then retry the read-only SDK command.",
    details,
    exitCode: 1,
  });
}

export function snapshotError(message, details) {
  return new SkillCliError(message, {
    code: "INVALID_SNAPSHOT",
    remediation:
      "Provide a normalized LP snapshot with positive current_price, lower_price, upper_price, token decimals, and token amounts.",
    details,
    exitCode: 1,
  });
}

function sanitizeDetails(details) {
  if (!details || typeof details !== "object") return details;
  const out = {};
  for (const [key, value] of Object.entries(details)) {
    if (/secret|seed|private|keypair/i.test(key)) {
      out[key] = "[redacted]";
    } else {
      out[key] = value;
    }
  }
  return out;
}

export function classifyError(error, fallbackCode = "UNEXPECTED_ERROR") {
  if (error instanceof SkillCliError) return error;

  const message = error instanceof Error ? error.message : String(error);
  const causeCode = error?.code;

  if (causeCode === "ENOENT") {
    return new SkillCliError(message, {
      code: "INPUT_FILE_NOT_FOUND",
      remediation: "Check the file path and retry with an existing readable JSON file.",
      details: { path: error.path },
      exitCode: 1,
    });
  }

  if (error instanceof SyntaxError) {
    return new SkillCliError(message, {
      code: "INVALID_JSON",
      remediation: "Fix the JSON syntax in the input file and retry.",
      exitCode: 1,
    });
  }

  if (/Cannot find package|Cannot find module|ERR_MODULE_NOT_FOUND/i.test(message)) {
    return dependencyError(message);
  }

  if (/Invalid public key|Non-base58|invalid base58|Invalid character/i.test(message)) {
    return new SkillCliError(message, {
      code: "INVALID_PUBLIC_KEY",
      remediation: "Use a valid public Solana address. Do not provide seed phrases or keypair files.",
      exitCode: 2,
    });
  }

  if (/fetch failed|aborted|timeout|ECONNREFUSED|ENOTFOUND|Operation not permitted|HTTP \d+/i.test(message)) {
    return rpcError(message);
  }

  if (/must be numeric|must be positive|lower_price must be less/i.test(message)) {
    return snapshotError(message);
  }

  return new SkillCliError(message, {
    code: fallbackCode,
    remediation: "Report the command, error code, and message to the user instead of retrying silently.",
    exitCode: 1,
  });
}

export function errorEnvelope(error, context = {}) {
  const normalized = classifyError(error, context.fallbackCode);
  return {
    ok: false,
    status: "error",
    script: context.script || null,
    operation: context.operation || null,
    read_only: context.readOnly ?? true,
    error_code: normalized.code,
    message: normalized.message,
    remediation: normalized.remediation,
    details: sanitizeDetails({
      ...(normalized.details || {}),
      ...(context.details || {}),
    }),
  };
}

export function writeJson(value, pretty = false, stream = process.stdout) {
  stream.write(`${JSON.stringify(value, null, pretty ? 2 : 0)}\n`);
}

export function exitWithError(error, context = {}) {
  const normalized = classifyError(error, context.fallbackCode);
  writeJson(errorEnvelope(normalized, context), context.pretty);
  process.exit(normalized.exitCode || 1);
}
