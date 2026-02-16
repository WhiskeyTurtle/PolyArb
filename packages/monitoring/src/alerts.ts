import axios from "axios";

export type AlertSeverity = "info" | "warning" | "critical";

export interface Alert {
  severity: AlertSeverity;
  title: string;
  message: string;
  metadata?: Record<string, string | number | boolean>;
}

export class AlertDispatcher {
  private readonly webhookUrl?: string;

  public constructor(webhookUrl?: string) {
    this.webhookUrl = webhookUrl;
  }

  public async send(alert: Alert): Promise<void> {
    const payload = {
      timestamp: new Date().toISOString(),
      ...alert,
    };

    // Console alerts are always enabled for operator visibility.
    console.log(JSON.stringify({ type: "alert", ...payload }));

    if (!this.webhookUrl) {
      return;
    }

    await axios.post(this.webhookUrl, payload, {
      timeout: 3_000,
      headers: {
        "content-type": "application/json",
      },
    });
  }
}
