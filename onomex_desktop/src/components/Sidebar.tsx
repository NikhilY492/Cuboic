import { NavLink, useNavigate } from 'react-router-dom'
import { useAuth } from '../contexts/AuthContext'
import { BrandLogo, NAV_ICONS, PosIcon } from './PosIcons'

const FULL_NAV_ITEMS = [
  { path: '/dashboard', key: 'dashboard', label: 'Dashboard', roles: ['Admin', 'Owner', 'Manager', 'Cashier'] },
  { path: '/pos', key: 'pos', label: 'POS Terminal', roles: ['Admin', 'Owner', 'Manager', 'Cashier', 'Waiter'] },
  { path: '/orders', key: 'orders', label: 'Orders', roles: ['Admin', 'Owner', 'Manager', 'Cashier', 'Waiter', 'Kitchen'] },
  { path: '/deliveries', key: 'bot', label: 'Robots', roles: ['Admin', 'Owner', 'Manager', 'Captain', 'Cashier', 'Waiter', 'Staff'] },
  { path: '/inventory', key: 'inventory', label: 'Inventory', roles: ['Admin', 'Owner', 'Manager'] },
  { path: '/recipes', key: 'recipes', label: 'Recipes', roles: ['Admin', 'Owner', 'Manager'] },
  { path: '/customers', key: 'crm', label: 'CRM', roles: ['Admin', 'Owner', 'Manager'] },
  { path: '/integrations', key: 'integrations', label: 'Integrations', roles: ['Admin', 'Owner'] },
  { path: '/reports', key: 'reports', label: 'Reports', roles: ['Admin', 'Owner'] },
  { path: '/settings', key: 'settings', label: 'Settings', roles: ['Admin', 'Owner', 'Manager'], isBottom: true },
]

interface SidebarProps {
  isOpen: boolean
  onClose: () => void
  onAccountClick: () => void
  initials: string
}

export default function Sidebar({ isOpen, onClose, onAccountClick, initials }: SidebarProps) {
  const { user } = useAuth()
  const navigate = useNavigate()
  const userRole = user?.role || 'Cashier'
  const visibleItems = FULL_NAV_ITEMS.filter((item) => item.roles.includes(userRole))

  return (
    <nav id="nav" className={isOpen ? 'open' : ''} aria-label="Primary navigation">
      <div
        className="logo"
        onClick={() => {
          navigate(visibleItems[0]?.path || '/pos')
          onClose()
        }}
        style={{ cursor: 'pointer' }}
        title="Onomex POS"
      >
        <BrandLogo />
      </div>

      <button className="nx" type="button" onClick={onClose} aria-label="Close navigation menu">
        <PosIcon name="x" size={20} />
        <span>Close</span>
      </button>

      {visibleItems.map((item) => (
        <NavLink
          key={item.path}
          to={item.path}
          data-p={item.key}
          className={({ isActive }) => (isActive ? 'on' : '')}
          style={item.isBottom ? { marginTop: 'auto' } : undefined}
          onClick={onClose}
        >
          {NAV_ICONS[item.key] || <PosIcon name={item.key} size={22} />}
          <span>{item.label}</span>
        </NavLink>
      ))}

      <button
        type="button"
        className="me"
        onClick={() => {
          onClose()
          onAccountClick()
        }}
        title="Account"
        aria-label="Account"
      >
        {initials}
      </button>
    </nav>
  )
}
