import { createBrowserRouter } from 'react-router';

import { AuthLoading } from '@/components/auth/auth-card';
import { pageLoaders } from '@/lib/page-loaders';
import { AppErrorPage, PageErrorPanel } from '@/pages/app-error-page';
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
                // Inside the layout: a page that fails keeps the menu.
                errorElement: <PageErrorPanel />,
                children: [
                  {
                    index: true,
                    lazy: async () => ({
                      Component: (await pageLoaders.dashboard()).DashboardPage,
                    }),
                  },
                  {
                    path: 'perfil',
                    lazy: async () => ({
                      Component: (await pageLoaders.profile()).ProfilePage,
                    }),
                  },
                  {
                    path: 'calendario',
                    lazy: async () => ({
                      Component: (await pageLoaders.calendar()).CalendarPage,
                    }),
                  },
                  {
                    path: 'integracoes',
                    lazy: async () => ({
                      Component: (await pageLoaders.integrations())
                        .IntegrationsPage,
                    }),
                  },
                  {
                    path: 'despesas',
                    lazy: async () => ({
                      Component: (await pageLoaders.expenses()).ExpensesPage,
                    }),
                  },
                  {
                    path: 'cofrinho',
                    lazy: async () => ({
                      Component: (await pageLoaders.piggy()).PiggyPage,
                    }),
                  },
                  {
                    path: 'entradas',
                    lazy: async () => ({
                      Component: (await pageLoaders.income()).IncomePage,
                    }),
                  },
                  {
                    path: 'moedas',
                    lazy: async () => ({
                      Component: (await pageLoaders.currencies())
                        .CurrenciesPage,
                    }),
                  },
                  {
                    path: 'patrimonio',
                    lazy: async () => ({
                      Component: (await pageLoaders.patrimony()).PatrimonyPage,
                    }),
                  },
                  { path: '*', element: <NotFoundPage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
  },
]);
