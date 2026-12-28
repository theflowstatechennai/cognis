/** Counts checks and sets the exit code, which is how run-selftests judges a file. */
export class Checker {
  private passed = 0;
  private readonly failures: string[] = [];

  constructor(private readonly name: string) {}

  public ok(condition: unknown, label: string): void {
    if (condition) this.passed++; else this.failures.push(label);
  }

  public equal(actual: unknown, expected: unknown, label: string): void {
    const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
    this.ok(a === e, `${label}: expected ${e}, got ${a}`);
  }

  /** Exits, because the engines under test keep timers running. */
  public finish(): never {
    console.log(`${this.name}: ${this.passed} passed, ${this.failures.length} failed`);
    this.failures.forEach((f) => console.error(`  FAIL ${f}`));
    process.exit(this.failures.length > 0 ? 1 : 0);
  }
}
