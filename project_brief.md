# Rootz Hair Co — System Project Brief
Reference this file in every Cursor prompt with `@PROJECT_BRIEF.md` so the AI stays
consistent with the team's use cases, data model, and business rules.

## Stack
- Plain HTML/CSS/JS, Bootstrap 5 for layout/styling
- Data layer: `js/data.js` — mock/localStorage now, swappable for Supabase later
  (function signatures must stay identical when Supabase is wired in)
- Reporting: Power BI (CSV now, Postgres/Supabase connector later, embedded via
  "Publish to Web" iframe in reports.html)

## The 4 Core Use Cases to Implement

### UC-01 — Manage Appointments
Actors: Client, Owner, Assistant.
- Create/reschedule/cancel/confirm appointment; mark no-show.
- Check staff availability + conflicts before confirming (RULE2: no staff double-booked).
- Cancellations require 12hr notice (RULE3) or a fee applies.
- Send reminder 24hrs before appointment (RULE8) — simulate as an in-app notification log for now.
- Statuses: Pending, Confirmed, Completed, Cancelled, No-show.

### UC-02 — Manage Wedding Bookings (Owner-only)
- Only the Owner role can access this module (IsWedding = True restricts access).
- Create booking: client, wedding date, number of sessions, linked services/products,
  deposit amount → creates a linked Transaction.
- Recalculate estimated total when services/products are added.
- Separate wedding calendar view from standard appointments.
- Deposit refunds must go back to original payment method (RULE5), never cash.
- Statuses: Pending, Confirmed, In Progress, Completed, Cancelled.

### UC-03 — Manage Clients
- Register client (unique by Phone + Email — no duplicates).
- View/update profile, appointment + service history.
- Loyalty points: auto-calculated when an appointment is completed & paid;
  can be redeemed against a transaction (cannot exceed balance).
- Archive client — only allowed if no active upcoming appointments.
- POPIA: only collect data for disclosed purposes; support deletion requests.

### UC-04 — Manage Products and Stock
- Add product (category, cost, price, reorder threshold) — block duplicate name+supplier.
- Auto-deduct stock when a product is used in a completed service (RULE4).
- Block deduction that would go negative — prompt stock recount instead.
- Low-stock alert when StockLevel < MinStockLevel.
- Manual restock (reject zero/negative quantities).
- Discontinue product only if not linked to active appointments.

## Data Model (from ERD / Class Diagram)

**Customer**: CustomerID (PK), FirstName, LastName, Email (unique), Phone (unique, 10 digits, SA format),
DateRegistered, Notes, LoyaltyPoints

**Staff**: StaffID (PK), FirstName, LastName, Role (Owner | Assistant), Email, Phone, IsActive

**Service**: ServiceID (PK), ServiceName (unique), Description, Price (ZAR), Duration (mins), IsActive

**Appointment**: AppointmentID (PK), CustomerID (FK), StaffID (FK), ServiceID (FK),
AppointmentDate, AppointmentTime, Duration, Status, IsWedding, Notes, CreatedAt

**WeddingBooking**: WeddingBookingID (PK), AppointmentID (FK), WeddingDate, NumberOfSessions,
DepositAmount, WeddingStatus

**Inventory**: ProductID (PK), ProductName (unique), Category (Hair Care | Colour | Treatment |
Equipment | Retail), StockLevel, MinStockLevel, UnitPrice, IsActive

**Transaction**: TransactionID (PK), AppointmentID (FK, nullable), CustomerID (FK), TransactionDate,
Amount, AmountPaid, PaymentMethod, PaymentStatus (Paid | Unpaid | Partial), TaxAmount, DiscountAmount

**InventoryTransaction**: InventoryID (FK), TransactionID (FK), UnitPrice, Quantity — links products
sold/used to a transaction.

**Notification**: NotificationID (PK), AppointmentID, CustomerID, Type, SentAt, Status

**Booking**: BookingID (PK), ServiceID (FK), ServicePrice — links a service to a booking event.

## Key Business Rules (must be enforced in the UI/logic layer)
- RULE1: Appointment must be Confirmed before service begins.
- RULE2: No staff double-booked at the same time.
- RULE3: Cancel 12hrs+ ahead or a fee applies.
- RULE4: Products used in a service are deducted from inventory after the service.
- RULE5: Deposit refunds go to original payment method only.
- RULE8: Reminders sent 24hrs before appointment.
- Client uniqueness: no duplicate Phone or Email.
- Stock cannot go negative; zero-stock products can't be booked/sold.
- Loyalty points only accrue on Completed + Paid appointments.

## Roles
- **Owner**: full access, including Wedding Bookings module.
- **Assistant**: appointments, clients, inventory — no wedding bookings.
- **Client**: self-service booking only (view own appointments, book/cancel/reschedule).

## Design Requirement
Custom, salon-appropriate look and feel (per lecturer brief) — not a generic default
Bootstrap theme. Suggested direction: warm, upscale salon palette (blush/gold/charcoal),
elegant serif headings paired with a clean sans-serif body font.
