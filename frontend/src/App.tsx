import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './auth/AuthContext';
import { RequireAuth } from './auth/RequireAuth';
import { Layout } from './components/Layout';
import { Login } from './pages/Login';
import { Inicio } from './pages/Inicio';
import { EnConstruccion } from './pages/EnConstruccion';
import { Usuarios } from './pages/Usuarios';

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route element={<RequireAuth />}>
            <Route element={<Layout />}>
              <Route path="/" element={<Inicio />} />
              <Route path="/productos" element={<EnConstruccion titulo="Productos y stock" />} />
              <Route path="/ventas" element={<EnConstruccion titulo="Ventas" />} />
              <Route path="/pedidos" element={<EnConstruccion titulo="Pedidos de clientes" />} />
              <Route path="/ingresos" element={<EnConstruccion titulo="Ingresos de mercadería" />} />

              <Route element={<RequireAuth roles={['administrador']} />}>
                <Route path="/reportes" element={<EnConstruccion titulo="Reportes" />} />
                <Route path="/usuarios" element={<Usuarios />} />
              </Route>
            </Route>
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}