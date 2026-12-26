import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { AppProvider, useApp } from './context/AppContext';
import { AdminPage } from './pages/AdminPage';
import { AuthPage } from './pages/AuthPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { DashboardPage } from './pages/DashboardPage';
import { HomePage } from './pages/HomePage';
import { JobsPage } from './pages/JobsPage';
import { PartnershipsPage } from './pages/PartnershipsPage';
import { PricingPage } from './pages/PricingPage';
import { ProductsPage } from './pages/ProductsPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { ServicesPage } from './pages/ServicesPage';

function RouterView() {
  const { route } = useApp();

  switch (route) {
    case '/products':
      return <ProductsPage />;
    case '/services':
      return <ServicesPage />;
    case '/jobs':
      return <JobsPage />;
    case '/projects':
      return <ProjectsPage />;
    case '/partnerships':
      return <PartnershipsPage />;
    case '/companies':
      return <CompaniesPage />;
    case '/pricing':
      return <PricingPage />;
    case '/auth':
      return <AuthPage />;
    case '/dashboard':
      return <DashboardPage />;
    case '/admin':
      return <AdminPage />;
    default:
      return <HomePage />;
  }
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <Layout>
          <RouterView />
        </Layout>
      </AppProvider>
    </ErrorBoundary>
  );
}
