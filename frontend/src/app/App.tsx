import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom'
import { Component, type ReactNode } from 'react'
import { AppearanceProvider } from '../features/appearance/AppearanceProvider'
import { SessionGate } from '../features/session/SessionGate'
import { CabinetGate } from '../features/cabinet/CabinetGate'
import { JobsPage } from '../pages/JobsPage'
import { JobPage } from '../pages/JobPage'
import { MyApplicationsPage } from '../pages/MyApplicationsPage'
import { WorkerProfilePage } from '../pages/WorkerProfilePage'
import '../features/candidate/candidate.css'
import { Shell } from './Shell'
import { ApplicationsPage } from '../pages/ApplicationsPage'
import { TeamPage } from '../pages/TeamPage'
import { SubscriptionsPage } from '../pages/SubscriptionsPage'
import { PartnerChannelsPage } from '../pages/PartnerChannelsPage'
import { GuidePage } from '../pages/GuidePage'
import { SettingsPage } from '../pages/SettingsPage'
import { NotFoundPage } from '../pages/NotFoundPage'
import { VacanciesPage } from '../pages/VacanciesPage'
import { TrudvsemImportPage } from '../pages/TrudvsemImportPage'
import { VacancyFormPage } from '../pages/VacancyFormPage'
import { VacancyPage } from '../pages/VacancyPage'
import '../features/vacancies/vacancies.css'
import '../features/applications/applications.css'

const router = createBrowserRouter([
  {
    element: (
      <SessionGate>
        <CabinetGate>
          <Shell />
        </CabinetGate>
      </SessionGate>
    ),
    errorElement: (
      <main className="fatal-error">
        <h1>Не удалось открыть страницу</h1>
        <p>Обновите приложение, чтобы попробовать снова.</p>
        <button onClick={() => window.location.reload()}>Обновить</button>
      </main>
    ),
    children: [
      { path: 'choose', element: null },
      { path: 'jobs', element: <JobsPage /> },
      { path: 'jobs/:id', element: <JobPage /> },
      { path: 'my-applications', element: <MyApplicationsPage /> },
      { path: 'profile', element: <WorkerProfilePage /> },
      { path: 'subscriptions', element: <SubscriptionsPage /> },
      { index: true, element: <Navigate to="/vacancies" replace /> },
      { path: 'vacancies', element: <VacanciesPage /> },
      { path: 'vacancies/new', element: <VacancyFormPage /> },
      { path: 'vacancies/import', element: <TrudvsemImportPage /> },
      { path: 'vacancies/:id', element: <VacancyPage /> },
      { path: 'vacancies/:id/edit', element: <VacancyFormPage /> },
      { path: 'vacancies/:id/copy', element: <VacancyFormPage copy /> },
      { path: 'applications', element: <ApplicationsPage /> },
      { path: 'team', element: <TeamPage /> },
      { path: 'channels', element: <PartnerChannelsPage /> },
      { path: 'guide', element: <GuidePage /> },
      { path: 'settings', element: <SettingsPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    if (this.state.failed)
      return (
        <main className="fatal-error">
          <h1>Не удалось открыть страницу</h1>
          <p>Обновите приложение, чтобы попробовать снова.</p>
          <button onClick={() => window.location.reload()}>Обновить</button>
        </main>
      )
    return this.props.children
  }
}
export function App() {
  return (
    <ErrorBoundary>
      <AppearanceProvider>
        <RouterProvider router={router} />
      </AppearanceProvider>
    </ErrorBoundary>
  )
}
