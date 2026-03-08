import * as vscode from "vscode";
import * as path from "path";
import { parse } from "jsonc-parser";
import { resolveEffectiveSnippetsDir } from "./profileSnippets";

type RawSnippet = {
  prefix?: string | string[];
  body?: string | string[];
  description?: string | string[];
  scope?: string;
};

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
      command: "snippetsSidebar.openSnippetFile",
      title: "Open Snippet File",
      arguments: [filePath]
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
      const resolved = await resolveEffectiveSnippetsDir(this.context);
      const snippetFiles = await this.findSnippetFiles(resolved.snippetsDir);

      const items: vscode.TreeItem[] = [
        new InfoItem("Profile", resolved.profileName),
        new InfoItem("Source", resolved.source),
        new InfoItem("Directory", resolved.snippetsDir)
      ];

      if (snippetFiles.length === 0) {
        items.push(new InfoItem("No snippet files found"));
        return items;
      }

      items.push(
        ...snippetFiles.map(
          (file) => new SnippetFileItem(file, path.basename(file))
        )
      );

      return items;
    }

    if (element instanceof SnippetFileItem) {
      const snippets = await this.readSnippetsFromFile(element.filePath);
      return Object.entries(snippets)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([name, snippet]) => new SnippetItem(name, snippet, element.filePath));
    }

    return [];
  }

  private async findSnippetFiles(dir: string): Promise<string[]> {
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

export function activate(context: vscode.ExtensionContext) {
  const provider = new SnippetsProvider(context);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("snippetsSidebar.view", provider),

    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("savedSnippetsSidebar.userSnippetsPath")) {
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
    )
  );
}

export function deactivate() {}