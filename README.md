# Saved Snippet Sidebar

Show your saved VS Code snippets in a dedicated sidebar view.

## Features

- Lists snippets from the active profile, default User/snippets, and workspace `.vscode/*.code-snippets`.
- Quick actions to refresh and open the source snippet file.
- Optional source/profile info rows at the top of the view.

## Usage

Open the **Snippets** activity bar item, then use the refresh action in the view title if needed.

## Extension Settings

This extension contributes the following settings:

- `savedSnippetsSidebar.userSnippetsPath`: Optional absolute path to the profile snippets directory to use instead of auto-detecting the active VS Code profile.
- `savedSnippetsSidebar.includeProfileSnippets`: Include snippets from the active VS Code profile.
- `savedSnippetsSidebar.includeDefaultSnippets`: Include snippets from the default User/snippets directory.
- `savedSnippetsSidebar.includeWorkspaceSnippets`: Include workspace snippet files from `.vscode/*.code-snippets`.
- `savedSnippetsSidebar.showSourceInfo`: Show source/profile/directory info rows at the top of the sidebar.

## Installing Locally

```bash
pnpm install
pnpm run package
pnpm dlx @vscode/vsce package --no-dependencies
code --install-extension saved-snippet-sidebar-0.0.1.vsix
```

Or use the VS Code command **Extensions: Install from VSIX...**.
