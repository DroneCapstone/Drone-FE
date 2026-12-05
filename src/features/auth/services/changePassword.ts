import { API_BASE_URL, API_WITH_CREDENTIALS } from "../../../config/api";
import { authService } from "./authService";

/** Do not expose server validation payloads, which may contain passwords. */
export class ChangePasswordError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChangePasswordError";
  }
}

export async function changePassword(
  oldPassword: string,
  newPassword: string,
  confirmPassword: string,
): Promise<void> {
  if (!oldPassword || !newPassword || !confirmPassword) {
    throw new ChangePasswordError("Please complete all password fields.");
  }
  if (oldPassword === newPassword) {
    throw new ChangePasswordError("The new password must be different from your current password.");
  }
  if (newPassword !== confirmPassword) {
    throw new ChangePasswordError("New passwords do not match.");
  }
  const token = authService.getAccessToken();
  if (!token) {
    throw new ChangePasswordError("Your session has expired. Please sign in again.");
  }

  // Unlike read requests, never automatically replay this mutation after a
  // 401: the response may indicate an incorrect current password.
  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}/auth/change-password`, {
      method: "POST",
      credentials: API_WITH_CREDENTIALS ? "include" : "omit",
      cache: "no-store",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        old_password: oldPassword,
        new_password: newPassword,
        confirm_new_password: confirmPassword,
      }),
    });
  } catch {
    throw new ChangePasswordError("Unable to confirm the password change. Check your connection and verify your credentials before trying again.");
  }
  if (!response.ok) {
    if ([400, 401, 403].includes(response.status)) {
      throw new ChangePasswordError("Password change was rejected. Check your current password and password requirements, or sign in again if your session expired.");
    }
    if (response.status === 422) {
      throw new ChangePasswordError("Check the password requirements and try again.");
    }
    if (response.status === 404) {
      throw new ChangePasswordError("Password change is currently unavailable.");
    }
    throw new ChangePasswordError("Unable to confirm the password change. Verify your credentials before trying again.");
  }
  // Swagger permits a JSON string; also accept the project's success envelope.
  if (response.status !== 204 && response.status !== 205) {
    let result: unknown;
    try {
      result = await response.json();
    } catch {
      throw new ChangePasswordError("Unable to confirm the password change. Verify your credentials before trying again.");
    }
    if (typeof result === "object" && result !== null && "success" in result && result.success === false) {
      throw new ChangePasswordError("Password change was rejected. Check your password requirements and try again.");
    }
  }
}
