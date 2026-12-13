export function syncServerJson(root?: string): {
  name: string;
  version: string;
};

export function releasePlan(tag: string, root?: string): {
  version: string;
  workspaces: string[];
};
