import fs from "fs";

export const readLastLogLines = (filePath: string, maxLines: number): string[] => {
  if (!fs.existsSync(filePath)) {
    return [];
  }
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split("\n").filter(Boolean);
  return lines.slice(-maxLines);
};
