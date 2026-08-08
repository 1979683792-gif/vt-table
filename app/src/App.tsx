import { Routes, Route } from 'react-router';
import Home from './pages/Home';
import Wizard from './pages/Wizard';
import Table from './pages/Table';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/wizard" element={<Wizard />} />
      <Route path="/table" element={<Table />} />
    </Routes>
  );
}
