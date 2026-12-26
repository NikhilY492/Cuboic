import { useState, useEffect, type CSSProperties } from 'react'
import { apiClient } from '../../api/apiClient'
import { useAuth } from '../../contexts/AuthContext'
import toast from 'react-hot-toast'
import { PosIcon } from '../../components/PosIcons'

export default function OutletSettingsTab() {
  const { user } = useAuth()
  const restaurantId = user?.restaurantId ?? ''

  const [outlets, setOutlets] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [editingOutlet, setEditingOutlet] = useState<any | null>(null)

  const [formData, setFormData] = useState({
    name: '',
    address: '',
    contactNumber: '',
    managerId: '',
    is_active: true,
  })

  // Geofencing state (restaurant-level config)
  const [geoConfig, setGeoConfig] = useState({
    latitude: '' as string | number,
    longitude: '' as string | number,
    geofenceEnabled: false,
    geofenceRadius: 25,
  })
  const [geoLoading, setGeoLoading] = useState(true)
  const [geoSaving, setGeoSaving] = useState(false)
  const [locating, setLocating] = useState(false)

  useEffect(() => {
    loadOutlets()
    loadGeoConfig()
  }, [restaurantId])

  const loadOutlets = async () => {
    if (!restaurantId) return
    try {
      setLoading(true)
      const res = await apiClient.get(`/settings/restaurant/${restaurantId}/outlets`)
      setOutlets(res.data)
    } catch {
      toast.error('Could not load outlets')
    } finally {
      setLoading(false)
    }
  }

  const loadGeoConfig = async () => {
    if (!restaurantId) return
    try {
      setGeoLoading(true)
      const res = await apiClient.get(`/restaurants/${restaurantId}`)
      const r = res.data
      setGeoConfig({
        latitude: r.latitude ?? '',
        longitude: r.longitude ?? '',
        geofenceEnabled: r.geofenceEnabled ?? false,
        geofenceRadius: r.geofenceRadius ?? 25,
      })
    } catch {
      // Non-critical, silently ignore
    } finally {
      setGeoLoading(false)
    }
  }

  const handleEdit = (outlet: any) => {
    setEditingOutlet(outlet)
    setFormData({
      name: outlet.name || '',
      address: outlet.address || '',
      contactNumber: outlet.contactNumber || '',
      managerId: outlet.managerId || '',
      is_active: outlet.is_active ?? true,
    })
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await apiClient.patch(`/settings/outlet/${editingOutlet.id}`, formData)
      toast.success('Outlet updated')
      setEditingOutlet(null)
      loadOutlets()
    } catch {
      toast.error('Could not update outlet')
    }
  }

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      toast.error('Geolocation is not supported in this environment')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoConfig((prev) => ({
          ...prev,
          latitude: parseFloat(pos.coords.latitude.toFixed(7)),
          longitude: parseFloat(pos.coords.longitude.toFixed(7)),
        }))
        toast.success('Location detected')
        setLocating(false)
      },
      () => {
        toast.error('Could not detect location — enter coordinates manually')
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  const handleSaveGeo = async (e: React.FormEvent) => {
    e.preventDefault()
    const lat = parseFloat(String(geoConfig.latitude))
    const lng = parseFloat(String(geoConfig.longitude))

    if (geoConfig.geofenceEnabled) {
      if (isNaN(lat) || isNaN(lng)) {
        toast.error('Enter valid GPS coordinates before enabling geofencing')
        return
      }
      if (lat < -90 || lat > 90) {
        toast.error('Latitude must be between -90 and 90')
        return
      }
      if (lng < -180 || lng > 180) {
        toast.error('Longitude must be between -180 and 180')
        return
      }
    }

    try {
      setGeoSaving(true)
      await apiClient.patch(`/restaurants/${restaurantId}`, {
        latitude: isNaN(lat) ? null : lat,
        longitude: isNaN(lng) ? null : lng,
        geofenceEnabled: geoConfig.geofenceEnabled,
        geofenceRadius: geoConfig.geofenceRadius,
      })
      toast.success('Geofencing settings saved')
    } catch {
      toast.error('Could not save geofencing settings')
    } finally {
      setGeoSaving(false)
    }
  }

  if (loading || geoLoading) {
    return (
      <div className="empty" style={{ margin: '24px 0' }}>
        Loading settings...
      </div>
    )
  }

  if (editingOutlet) {
    return (
      <form onSubmit={handleSave} className="fl">
        <div className="sg first">
          <h3>Edit Outlet · {editingOutlet.name}</h3>
          <small>Update branch address, phone, and active status</small>
        </div>

        <div className="f2">
          <div>
            <label htmlFor="outlet-name">Outlet Name</label>
            <div className="inp">
              <PosIcon name="store" size={18} />
              <input
                id="outlet-name"
                required
                type="text"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              />
            </div>
          </div>

          <div>
            <label htmlFor="outlet-phone">Contact Number</label>
            <div className="inp">
              <PosIcon name="phone" size={18} />
              <input
                id="outlet-phone"
                type="text"
                value={formData.contactNumber}
                onChange={(e) => setFormData({ ...formData, contactNumber: e.target.value })}
              />
            </div>
          </div>
        </div>

        <label htmlFor="outlet-address">Address</label>
        <div className="inp ta2">
          <PosIcon name="pin" size={18} />
          <textarea
            id="outlet-address"
            value={formData.address}
            onChange={(e) => setFormData({ ...formData, address: e.target.value })}
            rows={3}
          />
        </div>

        <label className="ck2" htmlFor="isActive">
          <input
            type="checkbox"
            id="isActive"
            checked={formData.is_active}
            onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
          />
          <span>Outlet is Active</span>
        </label>

        <div className="srf" style={{ marginTop: 24, paddingInline: 0, background: 'transparent' }}>
          <button type="button" onClick={() => setEditingOutlet(null)} className="btn o">
            Cancel
          </button>
          <button type="submit" className="btn">
            Save Changes
          </button>
        </div>
      </form>
    )
  }

  return (
    <div className="fl">
      <div className="sg first">
        <h3>Location Ordering</h3>
        <small>Only allow customers to order when physically near the restaurant.</small>
      </div>

      <form onSubmit={handleSaveGeo}>
        <div className="tgl">
          <div>
            <b>Enable geofencing</b>
            <div style={{ fontSize: 12.5, color: 'var(--mu)' }}>
              Customers must be within the set radius to check out
            </div>
          </div>
          <button
            type="button"
            aria-label="Enable geofencing"
            onClick={() =>
              setGeoConfig((prev) => ({ ...prev, geofenceEnabled: !prev.geofenceEnabled }))
            }
            className={`sw ${geoConfig.geofenceEnabled ? 'on' : ''}`}
          />
        </div>

        <div className="lb">
          <label htmlFor="geofence-radius">Geofence Radius</label>
          <b style={{ color: 'var(--pr)' }}>{geoConfig.geofenceRadius} m</b>
        </div>
        <input
          id="geofence-radius"
          type="range"
          min={10}
          max={100}
          step={5}
          value={geoConfig.geofenceRadius}
          onChange={(e) =>
            setGeoConfig((prev) => ({ ...prev, geofenceRadius: Number(e.target.value) }))
          }
          style={{ width: '100%', accentColor: 'var(--pr)', marginTop: 8 }}
        />
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 12,
            color: 'var(--mu)',
            marginTop: 4,
          }}
        >
          <span>10 m</span>
          <span>100 m</span>
        </div>

        <div className="lb">
          <label>Restaurant GPS Coordinates</label>
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locating}
            className="gloc"
          >
            <PosIcon name="loc" size={14} />
            <span>{locating ? 'Detecting...' : 'Use my location'}</span>
          </button>
        </div>

        <div className="f2" style={{ marginTop: 8 }}>
          <div>
            <label htmlFor="geo-lat" style={{ marginTop: 4, fontSize: 12 }}>
              Latitude
            </label>
            <input
              id="geo-lat"
              type="number"
              step="any"
              placeholder="e.g. 9.9312"
              value={geoConfig.latitude}
              onChange={(e) => setGeoConfig((prev) => ({ ...prev, latitude: e.target.value }))}
            />
          </div>
          <div>
            <label htmlFor="geo-lng" style={{ marginTop: 4, fontSize: 12 }}>
              Longitude
            </label>
            <input
              id="geo-lng"
              type="number"
              step="any"
              placeholder="e.g. 76.2673"
              value={geoConfig.longitude}
              onChange={(e) => setGeoConfig((prev) => ({ ...prev, longitude: e.target.value }))}
            />
          </div>
        </div>
        <div style={{ fontSize: 12, color: 'var(--mu)', marginTop: 6 }}>
          Get coordinates from Google Maps by right-clicking your restaurant location.
        </div>

        {geoConfig.geofenceEnabled && (!geoConfig.latitude || !geoConfig.longitude) && (
          <div className="tnote" style={{ background: 'var(--wnb)', color: 'var(--or)' }}>
            Geofencing is enabled, but no GPS coordinates are set. Save coordinates to enforce the radius.
          </div>
        )}

        <div className="srf" style={{ marginTop: 18, paddingInline: 0, background: 'transparent' }}>
          <span />
          <button type="submit" disabled={geoSaving} className="btn">
            {geoSaving ? 'Saving...' : 'Save Geofencing Settings'}
          </button>
        </div>
      </form>

      <div className="sg">
        <h3>Outlets</h3>
        <small>Manage your restaurant branches and locations</small>
      </div>

      {outlets.length === 0 ? (
        <div className="empty" style={{ marginTop: 14 }}>
          No outlets found for this restaurant.
        </div>
      ) : (
        <div className="cards" style={{ marginTop: 14 }}>
          {outlets.map((outlet) => (
            <div key={outlet.id} className="card">
              <div className="bar" style={{ marginBottom: 10 }}>
                <div className="sh">
                  <span className="ti" style={{ '--c': '#5a9a14' } as CSSProperties}>
                    <PosIcon name="pin" size={18} />
                  </span>
                  <div>
                    <b>{outlet.name}</b>
                    <div style={{ fontSize: 12, color: 'var(--mu)', fontWeight: 400 }}>
                      {outlet.address || 'No address set'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleEdit(outlet)}
                  className="ib2"
                  title="Edit Outlet"
                >
                  <PosIcon name="pencil" size={15} />
                </button>
              </div>

              <div className="cp" style={{ marginTop: 8 }}>
                <span>Contact</span>
                <b>{outlet.contactNumber || 'N/A'}</b>
              </div>
              <div className="cp" style={{ marginTop: 6 }}>
                <span>Status</span>
                <span className={outlet.is_active ? 'pl' : 'pl r'}>
                  {outlet.is_active ? 'Operating' : 'Inactive'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
