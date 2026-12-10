<p align="center">
  <img src="docs/assets/schemackozo-logo.png" alt="SCHEMACKOZO" width="200">
</p>

<h1 align="center">SCHEMACKOZO E-Commerce Manager AI</h1>

<p align="center">
  Self-hosted e-commerce administration with a secure AI integration API.<br>
  <a href="https://www.schemackozo.com">www.schemackozo.com</a>
</p>


SCHEMACKOZO E-Commerce Manager is a self-hosted administration platform for e-commerce operations. This full-stack application provides a modern, responsive interface for managing products, orders, customers, inventory, and analytics.

## 🚀 Features

### Product Management
- **Complete CRUD Operations**: Create, read, update, and delete products
- **Product Variants**: Support for different sizes, colors, and specifications
- **Image Management**: Upload and manage multiple product images
- **Categories**: Hierarchical product categorization
- **SEO Optimization**: Meta titles, descriptions, and URL slugs
- **Inventory Tracking**: Real-time stock management with low stock alerts

### Order Management
- **Order Processing**: Complete order lifecycle management
- **Status Tracking**: Monitor order status from pending to delivered
- **Customer Information**: Detailed customer profiles and order history
- **Payment Integration**: Support for various payment methods
- **Shipping Management**: Address management and shipping tracking

### Customer Management
- **Customer Profiles**: Comprehensive customer information
- **Order History**: Track all customer purchases
- **Address Management**: Multiple billing and shipping addresses
- **Marketing Preferences**: Email subscription management

### Analytics & Reporting
- **Dashboard Overview**: Key metrics and performance indicators
- **Sales Analytics**: Revenue tracking and trend analysis
- **Product Performance**: Best-selling products and inventory insights
- **User Activity**: Admin user actions and system events

### User Management
- **Role-Based Access**: Super admin, admin, and manager roles
- **Authentication**: Secure JWT-based authentication
- **Profile Management**: User profile and password management

### Real-Time Updates
- **Live Notifications**: Real-time updates via Socket.io
- **Dashboard Refresh**: Automatic data synchronization

## 🤖 AI integration

AI agents manage the store through `/api/v1/ai` with scoped API keys created by an administrator.
See [docs/AI_INTEGRATION.md](docs/AI_INTEGRATION.md) and [docs/API_REFERENCE.md](docs/API_REFERENCE.md).

### Agent skill

`agensi-skill/` contains the **SCHEMACKOZO E-Commerce Manager AI** skill for AI agents, in two
editions:

- **Standalone edition:** the one submitted to Agensi. It analyses the buyer's own product and
  order exports (stock alerts, restocking, revenue, comparisons, open orders, catalogue errors)
  with read-only scripts, and needs no connection.
- **Connector edition:** works with this application through the AI API. It is kept out of the
  submission until Agensi confirms the design in writing.

How to build and publish it: [docs/AGENSI_SKILL.md](docs/AGENSI_SKILL.md). Readiness and the
submission checklist: [docs/AGENSI_READINESS_REPORT.md](docs/AGENSI_READINESS_REPORT.md).

## 🛠 Tech Stack

### Backend
- **Runtime**: Node.js with TypeScript
- **Framework**: Express.js
- **Database**: PostgreSQL with UUID extension
- **Authentication**: JWT with bcrypt password hashing
- **Validation**: Express-validator
- **File Upload**: Multer
- **Real-Time**: Socket.io
- **Caching**: Redis (optional)
- **Email**: Nodemailer

### Frontend
- **Framework**: Vue 3 with Composition API
- **Build Tool**: Vite
- **UI Library**: Vuetify 3 (Material Design)
- **State Management**: Pinia
- **Routing**: Vue Router 4
- **HTTP Client**: Axios
- **Charts**: Chart.js with vue-chartjs
- **Notifications**: Vue Toastification
- **Icons**: Material Design Icons

### Development Tools
- **Linting**: ESLint
- **Formatting**: Prettier
- **Type Checking**: TypeScript
- **Testing**: Jest
- **Database Migration**: Custom scripts

## 🐳 Install on your server (Docker)

The recommended installation for production. It needs a Linux server with Docker Engine 24 or later
and the Compose plugin:

```bash
git clone https://github.com/Teteboy/ecommerce-admin.git /opt/schemackozo && cd /opt/schemackozo
./scripts/install.sh --domain shop.example.com     # HTTPS with automatic certificates
./scripts/setup-admin.sh                           # first administrator
```

Backups (`./scripts/backup.sh`), restore, updates, monitoring, your own reverse proxy and an external
database are covered in **[docs/SELF_HOSTING.md](docs/SELF_HOSTING.md)**.

## 📋 Prerequisites (development)

- Node.js 22 LTS or newer
- PostgreSQL 14 or newer
- npm
- Git

## 🚀 Development setup

### 1. Clone the Repository
```bash
git clone <repository-url>
cd ecommerce-admin
```

### 2. Backend Setup

```bash
cd backend
npm ci
cp .env.example .env      # then edit every placeholder — see docs/ENVIRONMENT_CONFIGURATION.md
openssl rand -base64 48   # paste the output as JWT_SECRET
```

Create an empty PostgreSQL database owned by a dedicated role, then:

```bash
npm run migrate                                   # creates or upgrades the schema; safe to repeat
npm run setup:admin -- --email you@example.com --first-name Ada --last-name Owner
npm run dev                                       # development
npm run build && npm start                        # production
```

There is **no default account**. `setup:admin` asks for the first administrator's password.

### 3. Frontend Setup

#### Install Dependencies
```bash
cd ../admin-dashboard
npm install
```

#### Environment Configuration (if needed)
The frontend uses proxy configuration in `vite.config.ts` for API calls.

#### Start Development Server
```bash
npm run dev
```

The frontend will be available at `http://localhost:3002`. It forwards `/api`, `/uploads` and `/socket.io` to the API on port 5000 (set `VITE_DEV_API_TARGET` to change it).

### 4. Production Build

#### Backend
```bash
cd backend
npm run build
npm start
```

#### Frontend
```bash
cd admin-dashboard
npm run build
npm run preview
```

## 📊 Database Schema

The application uses PostgreSQL with the following main tables:

- **users**: Admin user accounts with role-based permissions
- **products**: Product catalog with variants and images
- **categories**: Product categorization system
- **customers**: Customer information and profiles
- **orders**: Order management and tracking
- **inventory_transactions**: Stock movement tracking
- **analytics_events**: System events and user actions

## 🔐 First sign-in

Use the account created with `npm run setup:admin`. Older versions of this project shipped a public
default account; if your database still has it, upgrading forces that account to choose a new
password at its next sign-in. See `CHANGELOG.md` before upgrading.

## 📁 Project Structure

```
ecommerce-admin/
├── admin-dashboard/          # Vue.js frontend
│   ├── src/
│   │   ├── components/       # Reusable Vue components
│   │   ├── views/           # Page components
│   │   ├── stores/          # Pinia state management
│   │   ├── router/          # Vue Router configuration
│   │   └── layouts/         # Layout components
│   ├── public/              # Static assets
│   └── package.json
├── backend/                  # Node.js backend
│   ├── src/
│   │   ├── routes/          # API route handlers
│   │   ├── middleware/      # Express middleware
│   │   ├── config/          # Database and configuration
│   │   ├── scripts/         # Database scripts
│   │   └── server.ts        # Main server file
│   ├── uploads/             # File uploads directory
│   └── package.json
└── README.md
```

## 🔧 API Endpoints

### Authentication
- `POST /api/auth/login` - User login
- `POST /api/auth/logout` - User logout
- `GET /api/auth/profile` - Get user profile
- `PUT /api/auth/profile` - Update profile
- `PUT /api/auth/change-password` - Change password

### Products
- `GET /api/products` - List products with pagination
- `POST /api/products` - Create product
- `GET /api/products/:id` - Get product details
- `PUT /api/products/:id` - Update product
- `DELETE /api/products/:id` - Delete product
- `POST /api/products/:id/images` - Upload product images

### Orders
- `GET /api/orders` - List orders
- `GET /api/orders/:id` - Get order details
- `PUT /api/orders/:id` - Update order status

### Customers
- `GET /api/customers` - List customers
- `GET /api/customers/:id` - Get customer details

### Analytics
- `GET /api/analytics/dashboard` - Dashboard metrics
- `GET /api/analytics/sales` - Sales analytics

## 🧪 Testing

```bash
cd backend
export TEST_DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/ecommerce_test   # name must end in _test
npm test && npm run lint && npm run typecheck

cd ../admin-dashboard
npm test && npm run lint && npm run build
```

## 🚀 Deployment

Use the Docker installation above; [docs/SELF_HOSTING.md](docs/SELF_HOSTING.md) explains HTTPS,
backups and updates. To run without Docker, build both parts (`npm run build` in `backend/` and
`admin-dashboard/`), run `npm run migrate:prod` and `npm start` in `backend/`, and serve
`admin-dashboard/dist` with a web server that forwards `/api`, `/uploads` and `/socket.io` to the
API. `deploy/nginx/` holds a tested Nginx configuration with the security headers to start from.

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

## 📝 Ownership and license

- **Project owner (declared):** Tama Eugene Legrand, CEO of SCHEMACKOZO.
- **History:** the first commit carried "Hongfa Admin" / Hongfa Factory Germany GmbH branding.
  The owner states this was test content only; the application was not built for that company.
- **Status:** licensing terms for distributing the application are being finalised (decision D1 in
  `docs/IMPLEMENTATION_PLAN.md`).
- **The Agensi skill (standalone edition):** new content, with its own licence.

Details: [docs/OWNERSHIP_AND_LICENSING.md](docs/OWNERSHIP_AND_LICENSING.md).

## 📞 Support

For support or questions, contact SCHEMACKOZO via [www.schemackozo.com](https://www.schemackozo.com).

## 🔄 Version History

- **v1.0.0**: Initial release with core e-commerce functionality
  - Product management
  - Order processing
  - Customer management
  - Analytics dashboard
  - User authentication and authorization
