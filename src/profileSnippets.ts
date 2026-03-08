import * as vscode from "vscode";
import * as path from "path";
import * as os from "os";

type StorageJson = {
  userDataProfiles?: Array<{
    name?: string;
    location?: string;
  }>;
  profileAssociations?: {
    workspaces?: Record<string, string>;
    emptyWindow?: string;
  };
};

function normalizeFsPath(p: string): string {
  return path.normalize(p);
}

function resolveDefaultUserDataDir(): string {
  const home = os.homedir();

  switch (process.platform) {
    case "win32":
      return path.join(
        process.env.APPDATA || path.join(home, "AppData", "Roaming"),
        "Code"
      );
    case "darwin":
      return path.join(
        home,
        "Library",
        "Application Support",
        "Code"
      );
    default:
      return path.join(
        process.env.XDG_CONFIG_HOME || path.join(home, ".config"),
        "Code"
      );
  }
}

function resolvePortableUserDataDir(): string | undefined {
  const portable = process.env.VSCODE_PORTABLE;
  if (!portable) {
    return undefined;
  }

  return path.join(portable, "user-data");
}

function resolveUserDataDir(): string {
  return resolvePortableUserDataDir() ?? resolveDefaultUserDataDir();
}

function resolveGlobalStorageStatePath(context: vscode.ExtensionContext): string {
  const portable = process.env.VSCODE_PORTABLE;
  if (portable) {
    return path.join(portable, "user-data", "User", "globalStorage", "storage.json");
  }

  // More explicit and less magical than joining from globalStoragePath.
  return path.join(resolveUserDataDir(), "User", "globalStorage", "storage.json");
}

async function readJsonFile<T>(uri: vscode.Uri): Promise<T | undefined> {
  try {
    const raw = await vscode.workspace.fs.readFile(uri);
    return JSON.parse(Buffer.from(raw).toString("utf8")) as T;
  } catch {
    return undefined;
  }
}

function getPrimaryWorkspaceUri(): vscode.Uri | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri;
}

function getAssociatedProfileId(
  state: StorageJson,
  workspaceUri?: vscode.Uri
): string | undefined {
  if (!state.profileAssociations) {
    return undefined;
  }

  if (workspaceUri && state.profileAssociations.workspaces) {
    const associations = state.profileAssociations.workspaces;
    const workspaceKey = workspaceUri.toString();
    const match = associations[workspaceKey];
    if (typeof match === "string" && match.length > 0) {
      return match;
    }
  }

  if (typeof state.profileAssociations.emptyWindow === "string") {
    return state.profileAssociations.emptyWindow;
  }

  return undefined;
}

function getProfileNameById(state: StorageJson, profileId?: string): string {
  if (!profileId) {
    return "Default";
  }

  const profile = state.userDataProfiles?.find((p) => p.location === profileId);
  return profile?.name || "Default";
}

function resolveProfileSnippetsDir(profileId?: string): string {
  const userDir = path.join(resolveUserDataDir(), "User");

  if (!profileId) {
    return path.join(userDir, "snippets");
  }

  return path.join(userDir, "profiles", profileId, "snippets");
}

export async function resolveEffectiveSnippetsDir(
  context: vscode.ExtensionContext
): Promise<{
  snippetsDir: string;
  profileId?: string;
  profileName: string;
  source: "override" | "profile-workaround" | "default";
}> {
  const config = vscode.workspace.getConfiguration("savedSnippetsSidebar");
  const overridePath = config.get<string>("userSnippetsPath", "").trim();

  if (overridePath) {
    return {
      snippetsDir: normalizeFsPath(overridePath),
      profileName: "Manual Override",
      source: "override"
    };
  }

  const storageJsonPath = resolveGlobalStorageStatePath(context);
  const state = await readJsonFile<StorageJson>(vscode.Uri.file(storageJsonPath));

  if (state) {
    const workspaceUri = getPrimaryWorkspaceUri();
    const profileId = getAssociatedProfileId(state, workspaceUri);
    const profileName = getProfileNameById(state, profileId);

    return {
      snippetsDir: normalizeFsPath(resolveProfileSnippetsDir(profileId)),
      profileId,
      profileName,
      source: "profile-workaround"
    };
  }

  return {
    snippetsDir: normalizeFsPath(path.join(resolveUserDataDir(), "User", "snippets")),
    profileName: "Default",
    source: "default"
  };
}