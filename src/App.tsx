import { Navigate, Route, Routes } from 'react-router-dom'
import { useEffect } from 'react'
import { AppThemeProvider } from './components/AppThemeProvider'
import { FlowBoardPage } from './pages/FlowBoardPage'
import { registerLocalServerLifecycle } from './lib/localServerLifecycle'
import './App.css'

function App() {
  useEffect(() => registerLocalServerLifecycle(), [])

  return (
    <AppThemeProvider>
      <Routes>
        <Route
          path="/"
          element={<Navigate to="/flow/new" replace />}
        />
        <Route path="/flow/new" element={<FlowBoardPage launchMode="blank" />} />
        <Route path="/flow" element={<FlowBoardPage />} />
      </Routes>
    </AppThemeProvider>
  )
}

export default App
