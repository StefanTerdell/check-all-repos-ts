import { exec } from "child_process";
import { readdir } from "fs/promises";

const dirs = (await readdir(process.cwd(), { withFileTypes: true }))
  .filter((item) => item.isDirectory())
  .map((item) => item.name);

function execute(shellCommand: string) {
  return new Promise<
    | { ok: true; response: string }
    | { ok: false; error: string; response: string }
  >((resolve) => {
    exec(shellCommand, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, error: "err", response: err.toString() });
      } else if (!stdout && stderr) {
        resolve({ ok: false, error: "stderr", response: stderr });
      } else {
        resolve({ ok: true, response: stdout });
      }
    });
  });
}

function expectStartsWith(
  response: string,
  pattern: string,
):
  | { ok: true; response: string }
  | { ok: false; response: string; error: string } {
  if (response.startsWith(pattern)) {
    return {
      ok: true,
      response: response.substring(pattern.length),
    };
  } else {
    return {
      ok: false,
      error: `Should start with ${JSON.stringify(pattern)}`,
      response,
    };
  }
}

function expectChar(
  response: string,
  char: string,
):
  | { ok: true; before: string; after: string }
  | { ok: false; error: string; response: string } {
  const nextNewLine = response.indexOf(char);

  if (nextNewLine === -1) {
    return { ok: false, response, error: `${JSON.stringify(char)} not found` };
  }

  return {
    ok: true,
    before: response.substring(0, nextNewLine),
    after: response.substring(nextNewLine),
  };
}

type OkCheckDirResult = {
  ok: true;
  dir: string;
};

type ErrorCheckDirResult = {
  ok: false;
  error: string;
  response: string;
  dir: string;
};

async function checkDir(
  dir: string,
  hasPulled: boolean,
): Promise<OkCheckDirResult | ErrorCheckDirResult> {
  const shellResult = await execute(`cd ${dir} && git status`);

  if (!shellResult.ok) {
    return { dir, ...shellResult };
  }

  let response = shellResult.response;

  const onBranchResult = expectStartsWith(response, "On branch ");

  if (!onBranchResult.ok) {
    return { dir, ...onBranchResult };
  }

  response = onBranchResult.response;

  const branchResult = expectChar(response, "\n");

  if (!branchResult.ok) {
    return { dir, ...branchResult };
  }

  const branch = branchResult.before;

  if (branch !== "master" && branch !== "main") {
    return { dir, ok: false, error: `Strange branch: ${branch}`, response };
  }

  response = branchResult.after;

  const yourBranchResult = expectStartsWith(
    response,
    "\nYour branch is up to date with '",
  );

  if (!yourBranchResult.ok) {
    return { dir, ...yourBranchResult };
  }

  response = yourBranchResult.response;

  const remoteResult = expectChar(response, "'");

  if (!remoteResult.ok) {
    return { dir, ...remoteResult };
  }

  const remote = remoteResult.before;

  if (remote !== `origin/${branch}`) {
    return { dir, ok: false, error: `Weird remote: ${remote}`, response };
  }

  response = remoteResult.after;

  const nothingResult = expectStartsWith(
    response,
    "'.\n\nnothing to commit, working tree clean\n",
  );

  if (!nothingResult.ok) {
    return { dir, ...nothingResult };
  }

  if (!hasPulled) {
    const pullResult = await execute(`cd ${dir} && git pull`);

    if (!pullResult.ok) {
      return { dir, ...pullResult };
    }

    return await checkDir(dir, true);
  }

  return { ok: true, dir };
}

const results = await Promise.all(dirs.map((dir) => checkDir(dir, false)));

if (results.length) {
  const { okResults, errorResults } = results.reduce(
    (
      acc: {
        okResults: OkCheckDirResult[];
        errorResults: ErrorCheckDirResult[];
      },
      curr,
    ) => {
      if (curr.ok) {
        acc.okResults.push(curr);
      } else {
        acc.errorResults.push(curr);
      }

      return acc;
    },
    { okResults: [], errorResults: [] },
  );

  if (okResults.length) {
    console.log("Ok:");
    for (const ok of results.filter((x) => x.ok)) {
      console.log("-", ok.dir);
    }
  }

  if (errorResults.length) {
    console.log("Errors:");
    for (const err of results.filter((x) => !x.ok)) {
      console.log("-", err.dir);
      console.log("  Error:", JSON.stringify(err.error));
      console.log("  Response:", JSON.stringify(err.response));
    }
  }
} else {
  console.log("No results");
}
