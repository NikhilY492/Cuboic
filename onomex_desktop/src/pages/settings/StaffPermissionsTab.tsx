import { useState, useEffect } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { PosIcon } from '../../components/PosIcons'

const PERMISSIONS_MATRIX = [
  { group: 'Orders', perms: ['order.view', 'order.create', 'order.modify', 'order.cancel', 'order.discount'] },
  { group: 'Menu', perms: ['menu.view', 'menu.create', 'menu.modify', 'menu.delete'] },
  { group: 'Settings', perms: ['settings.view', 'settings.modify', 'settings.printers'] },
  { group: 'Staff', perms: ['staff.view', 'staff.manage', 'roles.manage'] },
  { group: 'Billing', perms: ['billing.view', 'billing.refund', 'billing.void'] },
]

export default function StaffPermissionsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  const [activeSubTab, setActiveSubTab] = useState<'staff' | 'roles'>('staff')
  const [staff, setStaff] = useState<any[]>([])
  const [roles, setRoles] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  const [showRoleModal, setShowRoleModal] = useState(false)
  const [editingRole, setEditingRole] = useState<any | null>(null)
  const [roleForm, setRoleForm] = useState({ name: '', permissions: [] as string[] })

  const [showStaffModal, setShowStaffModal] = useState(false)
  const [editingStaff, setEditingStaff] = useState<any | null>(null)
  const [staffForm, setStaffForm] = useState({ role: 'Staff', customRoleId: '' })

  const loadData = async () => {
    if (!restaurantId) return
    try {
      setLoading(true)
      const [staffRes, rolesRes] = await Promise.all([
        apiClient.get('/users'),
        apiClient.get('/users/roles'),
      ])
      setStaff(staffRes.data)
      setRoles(rolesRes.data)
    } catch {
      toast.error('Could not load staff and roles')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadData()
  }, [restaurantId])

  const handleRoleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (editingRole) {
        await apiClient.patch(`/users/roles/${editingRole.id}`, roleForm)
        toast.success('Role updated')
      } else {
        await apiClient.post('/users/roles', roleForm)
        toast.success('Role created')
      }
      setShowRoleModal(false)
      loadData()
    } catch {
      toast.error('Could not save role')
    }
  }

  const handleRoleDelete = async (id: string) => {
    if (!window.confirm('Delete this custom role?')) return
    try {
      await apiClient.delete(`/users/roles/${id}`)
      toast.success('Role deleted')
      loadData()
    } catch {
      toast.error('Could not delete role')
    }
  }

  const togglePermission = (perm: string) => {
    setRoleForm((prev) => {
      const perms = prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm]
      return { ...prev, permissions: perms }
    })
  }

  const handleStaffSave = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await apiClient.patch(`/users/${editingStaff.id}`, {
        role: staffForm.role,
        customRoleId: staffForm.customRoleId || null,
      })
      toast.success('Staff role saved')
      setShowStaffModal(false)
      loadData()
    } catch {
      toast.error('Could not update staff role')
    }
  }

  if (loading) {
    return (
      <div className="empty" style={{ margin: '24px 0' }}>
        Loading team accounts...
      </div>
    )
  }

  return (
    <div>
      <div className="bar" style={{ marginBottom: 18 }}>
        <div>
          <h3 style={{ margin: 0 }}>Team &amp; Permissions</h3>
          <small style={{ color: 'var(--mu)' }}>
            Assign counter roles and custom permission sets
          </small>
        </div>
        <div className="tabs">
          <button
            type="button"
            className={activeSubTab === 'staff' ? 'on' : ''}
            onClick={() => setActiveSubTab('staff')}
          >
            Staff List ({staff.length})
          </button>
          <button
            type="button"
            className={activeSubTab === 'roles' ? 'on' : ''}
            onClick={() => setActiveSubTab('roles')}
          >
            Custom Roles ({roles.length})
          </button>
        </div>
      </div>

      {activeSubTab === 'staff' && (
        <div>
          {staff.length === 0 ? (
            <div className="empty">No staff accounts found for this restaurant.</div>
          ) : (
            staff.map((member) => {
              const init = (member.name || member.user_id || 'ST').slice(0, 2).toUpperCase()
              return (
                <div key={member.id} className="li">
                  <div className="av" style={{ marginRight: 0 }}>
                    {init}
                  </div>
                  <div>
                    <b>{member.name}</b>
                    <small>
                      @{member.user_id} · {member.customRole ? 'Custom Role' : 'System Role'}
                    </small>
                  </div>
                  <span className="pl b" style={{ marginRight: 8 }}>
                    {member.customRole?.name || member.role}
                  </span>
                  <button
                    type="button"
                    className="btn o"
                    onClick={() => {
                      setEditingStaff(member)
                      setStaffForm({
                        role: member.role,
                        customRoleId: member.customRoleId || '',
                      })
                      setShowStaffModal(true)
                    }}
                  >
                    Manage Role
                  </button>
                </div>
              )
            })
          )}
        </div>
      )}

      {activeSubTab === 'roles' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
            <button
              type="button"
              className="btn"
              onClick={() => {
                setEditingRole(null)
                setRoleForm({ name: '', permissions: [] })
                setShowRoleModal(true)
              }}
            >
              + Create Role
            </button>
          </div>

          {roles.length === 0 ? (
            <div className="empty">
              No custom roles defined yet — create a role to grant granular POS permissions.
            </div>
          ) : (
            <div className="cards">
              {roles.map((role) => (
                <div key={role.id} className="card">
                  <div className="bar" style={{ marginBottom: 10 }}>
                    <div>
                      <b>{role.name}</b>
                      <div style={{ fontSize: 12, color: 'var(--mu)' }}>
                        {role.permissions.length} permissions active
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 4 }}>
                      <button
                        type="button"
                        className="ib2"
                        title="Edit Role"
                        onClick={() => {
                          setEditingRole(role)
                          setRoleForm({ name: role.name, permissions: role.permissions || [] })
                          setShowRoleModal(true)
                        }}
                      >
                        <PosIcon name="pencil" size={15} />
                      </button>
                      <button
                        type="button"
                        className="ib2"
                        style={{ color: 'var(--rd)' }}
                        title="Delete Role"
                        onClick={() => handleRoleDelete(role.id)}
                      >
                        <PosIcon name="trash" size={15} />
                      </button>
                    </div>
                  </div>
                  <div>
                    {role.permissions.slice(0, 5).map((p: string) => (
                      <span key={p} className="chip">
                        {p}
                      </span>
                    ))}
                    {role.permissions.length > 5 && (
                      <span className="chip">+{role.permissions.length - 5} more</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Role Editor Modal */}
      {showRoleModal && (
        <div className="mb2" onClick={() => setShowRoleModal(false)}>
          <div className="md wide" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <h3 style={{ margin: 0 }}>{editingRole ? 'Edit Custom Role' : 'Create Custom Role'}</h3>
              <button type="button" className="mx" onClick={() => setShowRoleModal(false)}>
                <PosIcon name="x" size={18} />
              </button>
            </div>
            <form onSubmit={handleRoleSave}>
              <div className="mbd fl">
                <label htmlFor="role-name" style={{ marginTop: 0 }}>
                  Role Name
                </label>
                <input
                  id="role-name"
                  required
                  type="text"
                  value={roleForm.name}
                  onChange={(e) => setRoleForm({ ...roleForm, name: e.target.value })}
                  placeholder="e.g. Shift Manager"
                />

                <label>Permission Matrix</label>
                <div className="cards" style={{ marginTop: 6 }}>
                  {PERMISSIONS_MATRIX.map((group) => (
                    <div key={group.group} className="card" style={{ padding: 14 }}>
                      <b style={{ display: 'block', marginBottom: 10 }}>{group.group}</b>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                        {group.perms.map((perm) => {
                          const hasPerm = roleForm.permissions.includes(perm)
                          return (
                            <label
                              key={perm}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 10,
                                margin: 0,
                                color: hasPerm ? 'var(--tx)' : 'var(--mu)',
                                cursor: 'pointer',
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={hasPerm}
                                onChange={() => togglePermission(perm)}
                              />
                              <span>{perm}</span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="mf">
                <button type="button" className="btn o" onClick={() => setShowRoleModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Role
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Assign Staff Role Modal */}
      {showStaffModal && (
        <div className="mb2" onClick={() => setShowStaffModal(false)}>
          <div className="md" onClick={(e) => e.stopPropagation()}>
            <div className="mh">
              <div>
                <h3 style={{ margin: 0 }}>Assign Role</h3>
                <small style={{ color: 'var(--mu)' }}>{editingStaff?.name}</small>
              </div>
              <button type="button" className="mx" onClick={() => setShowStaffModal(false)}>
                <PosIcon name="x" size={18} />
              </button>
            </div>
            <form onSubmit={handleStaffSave}>
              <div className="mbd fl">
                <label htmlFor="sys-role" style={{ marginTop: 0 }}>
                  System Role
                </label>
                <select
                  id="sys-role"
                  value={staffForm.role}
                  onChange={(e) => setStaffForm({ ...staffForm, role: e.target.value })}
                >
                  {['Admin', 'Owner', 'Manager', 'Captain', 'Cashier', 'Waiter', 'Kitchen', 'Staff'].map(
                    (r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    )
                  )}
                </select>
                <label htmlFor="custom-role">Custom Role Override</label>
                <select
                  id="custom-role"
                  value={staffForm.customRoleId}
                  onChange={(e) => setStaffForm({ ...staffForm, customRoleId: e.target.value })}
                >
                  <option value="">None (use system role)</option>
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="mf">
                <button type="button" className="btn o" onClick={() => setShowStaffModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn">
                  Save Role
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
