"use client";

const ACCOUNTS = [
  { label: "Alex Rivera", role: "Player", email: "alex@thirdshot.app" },
  { label: "Mara Chen", role: "Club owner", email: "mara@thirdshot.app" },
  { label: "Theo Brooks", role: "Tournament director", email: "staff@thirdshot.app" },
  { label: "Jordan Blake", role: "Platform admin", email: "admin@thirdshot.app" },
];

export function DemoLogin() {
  function fill(email: string) {
    const emailInput = document.getElementById("login-email") as HTMLInputElement | null;
    const passwordInput = document.getElementById("login-password") as HTMLInputElement | null;
    if (emailInput) {
      emailInput.value = email;
      emailInput.dispatchEvent(new Event("input", { bubbles: true }));
    }
    if (passwordInput) {
      passwordInput.value = "demo1234";
      passwordInput.dispatchEvent(new Event("input", { bubbles: true }));
      passwordInput.focus();
    }
  }

  return (
    <div className="demo-login">
      <div className="demo-login-title">Try a demo account — password demo1234</div>
      <div className="demo-login-buttons">
        {ACCOUNTS.map((account) => (
          <button key={account.email} type="button" className="demo-account" onClick={() => fill(account.email)}>
            <strong>{account.label}</strong>
            <span>{account.role}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
