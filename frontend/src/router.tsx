import { createBrowserRouter } from 'react-router';

import { AuthLoading } from '@/components/auth/auth-card';
import { AppErrorPage } from '@/pages/app-error-page';
import { AppLayout } from '@/pages/layout/app-layout';
import { AuthGuard } from '@/pages/layout/auth-guard';
import { LoginPage } from '@/pages/login-page';
import { NotFoundPage } from '@/pages/not-found-page';
import { RecoverPasswordPage } from '@/pages/recover-password-page';
import { RegisterPage } from '@/pages/register-page';

// Signed-in pages load on demand: charts and forms are most of the bundle and
// the login screen needs none of them.
export const router = createBrowserRouter([
  {
    errorElement: <AppErrorPage />,
    hydrateFallbackElement: <AuthLoading />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/recuperar-senha', element: <RecoverPasswordPage /> },
      {
        element: <AuthGuard />,
        children: [
          {
            path: '/oauth/consent',
            lazy: async () => ({
              Component: (await import('@/pages/oauth-consent-page'))
                .OAuthConsentPage,
            }),
          },
          {
            path: '/',
            element: <AppLayout />,
            children: [
              {
                index: true,
                lazy: async () => ({
                  Component: (await import('@/pages/dashboard-page'))
                    .DashboardPage,
                }),
              },
              {
                path: 'perfil',
                lazy: async () => ({
                  Component: (await import('@/pages/profile-page')).ProfilePage,
                }),
              },
              {
                path: 'calendario',
                lazy: async () => ({
                  Component: (await import('@/pages/calendar-page'))
                    .CalendarPage,
                }),
              },
              {
                path: 'integracoes',
                lazy: async () => ({
                  Component: (await import('@/pages/integrations-page'))
                    .IntegrationsPage,
                }),
              },
              {
                path: 'despesas',
                lazy: async () => ({
                  Component: (await import('@/pages/expenses-page'))
                    .ExpensesPage,
                }),
              },
              {
                path: 'cofrinho',
                lazy: async () => ({
                  Component: (await import('@/pages/piggy-page')).PiggyPage,
                }),
              },
              {
                path: 'entradas',
                lazy: async () => ({
                  Component: (await import('@/pages/income-page')).IncomePage,
                }),
              },
              {
                path: 'moedas',
                lazy: async () => ({
                  Component: (await import('@/pages/currencies-page'))
                    .CurrenciesPage,
                }),
              },
              {
                path: 'patrimonio',
                lazy: async () => ({
                  Component: (await import('@/pages/patrimony-page'))
                    .PatrimonyPage,
                }),
              },
              { path: '*', element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);
