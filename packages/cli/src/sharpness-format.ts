export function formatSharpness(score: number | null, edgeCoverage: number): string {
  const scoreText = score === null ? 'n/a' : score.toFixed(2);
  return `sharpness ${scoreText} (edge coverage ${(edgeCoverage * 100).toFixed(2)}%)`;
}
