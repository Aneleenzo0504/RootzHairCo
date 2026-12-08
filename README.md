# Rootz Hair Co — Salon Management System

A web-based management system for **Rootz Hair Co**, a hair salon. It brings the day-to-day running of the salon into one place: booking appointments, managing clients, tracking inventory, processing checkout, planning wedding bookings and viewing business reports.

🔗 Live DEMO:rootz-hair-co.netlify.app


> **Demo login**
> Email: `Carey-Walker@beautybar.co.za
> Password: RootzOwner2026!


---
## Features

- **Secure login and password reset** — staff sign in with their own accounts, with a self-service password reset flow.
- **Appointments** — create, view and manage client bookings.
- **Client management** — keep client details and history in one place.
- **Checkout** — process payments for services and products.
- **Inventory** — track stock levels of salon products.
- **Wedding bookings** — plan and manage bridal and wedding-party hair services.
- **Reports** — view business performance at a glance.
- **User management** — manage staff accounts and access.
- **Profile** — staff can view and update their own details.

---

## Tech Stack

- **Frontend:** HTML5, CSS3, JavaScript
- **Backend & Database:** [Supabase](https://supabase.com) (PostgreSQL, authentication)
- **Hosting:** Netlify
- **UI:** Font Awesome icons, Google Fonts (Manrope, Cormorant Garamond)

---

## Project Structure

```
RootzHairCo/
├── assets/          # Images and media
├── css/             # Stylesheets
├── js/              # Page logic and Supabase integration
├── sql/             # Database schema and setup scripts
├── supabase/        # Supabase configuration
├── vendor/          # Third-party libraries
├── index.html       # Dashboard / home
├── login.html       # Sign in
├── reset.html       # Password reset
├── appointments.html
├── clients.html
├── checkout.html
├── inventory.html
├── weddings.html
├── reports.html
├── users.html
└── profile.html
```

---

## Running Locally

1. Clone the repository:
   ```bash
   git clone https://github.com/Aneleenzo0504/RootzHairCo.git
   ```
2. Open the folder in your code editor.
3. Create a Supabase project and run the scripts in the `sql/` folder to set up the database.
4. Add your Supabase project URL and anon key to the config file in `js/`.
5. Open `index.html` with a local server (for example, the **Live Server** extension in VS Code or Cursor).

---

## Author

**Anele Ralatala**
- GitHub: [Aneleenzo0504](https://github.com/Aneleenzo0504)
