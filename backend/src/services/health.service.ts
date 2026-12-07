export class HealthService {
  constructor(private readonly repository: { check(): Promise<void> }) {}

  async checkDatabase(): Promise<void> {
    await this.repository.check();
  }
}
