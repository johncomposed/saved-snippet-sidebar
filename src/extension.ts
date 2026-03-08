import * as vscode from "vscode";
import * as path from "path";
import { parse } from "jsonc-parser";
import {
  getDefaultUserSnippetsDir,
  resolveProfileSnippetsDir
} from "./profileSnippets";

type RawSnippet = {
  prefix?: string | string[];
  body?: string | string[];
  description?: string | string[];
  scope?: string;
};

type SourceKind = "profile" | "default" | "workspace";

type SourceDescriptor = {
  kind: SourceKind;
  label: string;
  description?: string;
  dir?: string;
  files: string[];
  profileName?: string;
  detectionSource?: string;
};

class SourceItem extends vscode.TreeItem {
  constructor(public readonly source: SourceDescriptor) {
    super(source.label, vscode.TreeItemCollapsibleState.Expanded);
    this.description = source.description;
    this.contextValue = "source";
    this.iconPath = new vscode.ThemeIcon("folder-library");
    this.tooltip = source.dir ?? source.label;
  }
}

class SnippetFileItem extends vscode.TreeItem {
  constructor(
    public readonly filePath: string,
    public readonly labelText: string
  ) {
    super(labelText, vscode.TreeItemCollapsibleState.Collapsed);
    this.contextValue = "snippetFile";
    this.tooltip = filePath;
    this.resourceUri = vscode.Uri.file(filePath);
    this.command = {
      command: "snippetsSidebar.openSnippetFile",
      title: "Open Snippet File",
      arguments: [filePath]
    };
  }
}

class SnippetItem extends vscode.TreeItem {
  constructor(
    public readonly snippetName: string,
    public readonly snippet: RawSnippet,
    public readonly filePath: string
  ) {
    super(snippetName, vscode.TreeItemCollapsibleState.None);

    const prefix = Array.isArray(snippet.prefix)
      ? snippet.prefix.join(", ")
      : snippet.prefix ?? "";

    const body = Array.isArray(snippet.body)
      ? snippet.body.join("\n")
      : snippet.body ?? "";

    const scope = snippet.scope ?? "";

    this.description = prefix || undefined;
    this.tooltip = new vscode.MarkdownString(
      [
        `**${snippetName}**`,
        prefix ? `Prefix: \`${prefix}\`` : "",
        scope ? `Scope: \`${scope}\`` : "",
        body ? `\n\`\`\`\n${body}\n\`\`\`` : ""
      ]
        .filter(Boolean)
        .join("\n\n")
    );

    this.contextValue = "snippet";
    this.iconPath = new vscode.ThemeIcon("symbol-snippet");
    this.command = {
      command: "snippetsSidebar.insertSnippet",
      title: "Insert Snippet",
      arguments: [snippetName, snippet, filePath]
    };
  }
}

class InfoItem extends vscode.TreeItem {
  constructor(label: string, description?: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.contextValue = "info";
    this.iconPath = new vscode.ThemeIcon("info");
  }
}

class SnippetsProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  private _onDidChangeTreeData = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(private readonly context: vscode.ExtensionContext) {}

  refresh(): void {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(element: vscode.TreeItem): vscode.TreeItem {
    return element;
  }

  async getChildren(element?: vscode.TreeItem): Promise<vscode.TreeItem[]> {
    if (!element) {
      const config = vscode.workspace.getConfiguration("savedSnippetsSidebar");
      const showSourceInfo = config.get<boolean>("showSourceInfo", true);
      const sources = await this.getEnabledSources();

      const items: vscode.TreeItem[] = [];

      if (showSourceInfo) {
        for (const source of sources) {
          items.push(
            new InfoItem(`${source.label} (${source.files.length})`, source.description),
            new InfoItem("Directory", source.dir ?? "N/A")
          );

          if (source.profileName) {
            items.push(new InfoItem("Profile", source.profileName));
          }

          if (source.detectionSource) {
            items.push(new InfoItem("Detection", source.detectionSource));
          }
        }
      }

      if (sources.length === 0) {
        items.push(new InfoItem("No sources enabled"));
        return items;
      }

      items.push(...sources.map((source) => new SourceItem(source)));
      return items;
    }

    if (element instanceof SourceItem) {
      if (element.source.files.length === 0) {
        return [new InfoItem("No snippet files found")];
      }

      return element.source.files.map(
        (file) => new SnippetFileItem(file, path.basename(file))
      );
    }

    if (element instanceof SnippetFileItem) {
      const snippets = await this.readSnippetsFromFile(element.filePath);
      return Object.entries(snippets)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, snippet]) => new SnippetItem(name, snippet, element.filePath));
    }

    return [];
  }

  private async getEnabledSources(): Promise<SourceDescriptor[]> {
    const config = vscode.workspace.getConfiguration("savedSnippetsSidebar");
    const includeProfile = config.get<boolean>("includeProfileSnippets", true);
    const includeDefault = config.get<boolean>("includeDefaultSnippets", true);
    const includeWorkspace = config.get<boolean>("includeWorkspaceSnippets", true);

    const sources: SourceDescriptor[] = [];
    const seenDirs = new Set<string>();

    if (includeDefault) {
      const dir = getDefaultUserSnippetsDir();
      const files = await this.findSnippetFilesInDir(dir);

      if (files.length > 0 && !seenDirs.has(dir)) {
        seenDirs.add(dir);
        sources.push({
          kind: "default",
          label: "Default Snippets",
          description: "User/snippets",
          dir,
          files
        });
      }
    }

    if (includeProfile) {
      const resolved = await resolveProfileSnippetsDir();
      const files = await this.findSnippetFilesInDir(resolved.snippetsDir);

      if (files.length > 0 && !seenDirs.has(resolved.snippetsDir)) {
        seenDirs.add(resolved.snippetsDir);
        sources.push({
          kind: "profile",
          label: "Profile Snippets",
          description: resolved.profileName,
          dir: resolved.snippetsDir,
          files,
          profileName: resolved.profileName,
          detectionSource: resolved.source
        });
      }
    }

    if (includeWorkspace) {
      const files = await this.findWorkspaceSnippetFiles();

      if (files.length > 0) {
        sources.push({
          kind: "workspace",
          label: "Workspace Snippets",
          description: ".vscode/*.code-snippets",
          files
        });
      }
    }

    return sources;
  }

  private async findSnippetFilesInDir(dir: string): Promise<string[]> {
    try {
      const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.file(dir));
      return entries
        .filter(([name, fileType]) => {
          return (
            fileType === vscode.FileType.File &&
            (name.endsWith(".json") || name.endsWith(".code-snippets"))
          );
        })
        .map(([name]) => path.join(dir, name))
        .sort((a, b) => a.localeCompare(b));
    } catch {
      return [];
    }
  }

  private async findWorkspaceSnippetFiles(): Promise<string[]> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    const results: string[] = [];

    for (const folder of folders) {
      try {
        const vscodeDir = vscode.Uri.joinPath(folder.uri, ".vscode");
        const entries = await vscode.workspace.fs.readDirectory(vscodeDir);

        for (const [name, fileType] of entries) {
          if (fileType === vscode.FileType.File && name.endsWith(".code-snippets")) {
            results.push(vscode.Uri.joinPath(vscodeDir, name).fsPath);
          }
        }
      } catch {
        // ignore missing .vscode dirs
      }
    }

    return results.sort((a, b) => a.localeCompare(b));
  }

  private async readSnippetsFromFile(filePath: string): Promise<Record<string, RawSnippet>> {
    try {
      const raw = await vscode.workspace.fs.readFile(vscode.Uri.file(filePath));
      const text = Buffer.from(raw).toString("utf8");
      const parsed = parse(text);

      if (parsed && typeof parsed === "object") {
        return parsed as Record<string, RawSnippet>;
      }

      return {};
    } catch {
      return {};
    }
  }
}

function toSnippetString(snippet: RawSnippet): vscode.SnippetString {
  const body = Array.isArray(snippet.body)
    ? snippet.body.join("\n")
    : (snippet.body ?? "");

  return new vscode.SnippetString(body);
}

async function insertSnippetIntoEditor(snippetName: string, snippet: RawSnippet): Promise<void> {
  const editor = vscode.window.activeTextEditor;

  if (!editor) {
    void vscode.window.showWarningMessage(
      `Cannot insert "${snippetName}" because there is no active editor.`
    );
    return;
  }

  const snippetString = toSnippetString(snippet);
  await editor.insertSnippet(snippetString, editor.selections);
}

export function activate(context: vscode.ExtensionContext) {
  const provider = new SnippetsProvider(context);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("snippetsSidebar.view", provider),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (
        e.affectsConfiguration("savedSnippetsSidebar.userSnippetsPath") ||
        e.affectsConfiguration("savedSnippetsSidebar.includeProfileSnippets") ||
        e.affectsConfiguration("savedSnippetsSidebar.includeDefaultSnippets") ||
        e.affectsConfiguration("savedSnippetsSidebar.includeWorkspaceSnippets") ||
        e.affectsConfiguration("savedSnippetsSidebar.showSourceInfo")
      ) {
        provider.refresh();
      }
    }),

    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      provider.refresh();
    }),

    vscode.commands.registerCommand("snippetsSidebar.refresh", () => {
      provider.refresh();
    }),

    vscode.commands.registerCommand(
      "snippetsSidebar.openSnippetFile",
      async (filePath: string) => {
        const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
        await vscode.window.showTextDocument(doc);
      }
    ),
    vscode.commands.registerCommand(
      "snippetsSidebar.insertSnippet",
      async (snippetName: string, snippet: RawSnippet) => {
        await insertSnippetIntoEditor(snippetName, snippet);
      }
    )
  );
}

export function deactivate() {}