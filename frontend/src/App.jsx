import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Patients from './pages/Patients';
import Appointments from './pages/Appointments';
import Odontogram from './pages/Odontogram';
import Treatments from './pages/Treatments';
import Quotes from './pages/Quotes';
import Finance from './pages/Finance';
import Inventory from './pages/Inventory';
import Users from './pages/Users';
import Doctors from './pages/Doctors';
import PatientDetail from './pages/PatientDetail';
import FollowUps from './pages/FollowUps';
import Help from './pages/Help';
import PrintQuote from './pages/PrintQuote';
import PrintReceipt from './pages/PrintReceipt';
import Layout from './components/Layout';

const PrivateRoute = ({ children }) => {
  const token = localStorage.getItem('token');
  return token ? children : <Navigate to="/login" />;
};

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/print/quote/:id" element={<PrivateRoute><PrintQuote /></PrivateRoute>} />
      <Route path="/print/receipt/:id" element={<PrivateRoute><PrintReceipt /></PrivateRoute>} />
      <Route path="/" element={
        <PrivateRoute>
          <Layout />
        </PrivateRoute>
      }>
        <Route index element={<Dashboard />} />
        <Route path="patients" element={<Patients />} />
        <Route path="patients/:id" element={<PatientDetail />} />
        <Route path="appointments" element={<Appointments />} />
        <Route path="odontogram" element={<Odontogram />} />
        <Route path="treatments" element={<Treatments />} />
        <Route path="quotes" element={<Quotes />} />
        <Route path="finance" element={<Finance />} />
        <Route path="inventory" element={<Inventory />} />
        <Route path="followups" element={<FollowUps />} />
        <Route path="help" element={<Help />} />
        <Route path="doctors" element={<Doctors />} />
        <Route path="users" element={<Users />} />
      </Route>
    </Routes>
  );
}
