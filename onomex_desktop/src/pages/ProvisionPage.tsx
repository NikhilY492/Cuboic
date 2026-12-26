import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import toast from 'react-hot-toast'
import { useAuth } from '../contexts/AuthContext'
import { useTheme } from '../contexts/ThemeContext'
import { BrandLogo, PosIcon } from '../components/PosIcons'

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:3000'

export default function ProvisionPage() {
  const [userId, setUserId] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [showPass, setShowPass] = useState(false)
  const [error, setError] = useState('')

  const { login } = useAuth()
  const { isDark, toggleTheme } = useTheme()
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!userId.trim() || !password) {
      toast.error('Please enter Username / Staff ID and password')
      return
    }

    setLoading(true)
    setError('')
    try {
      const response = await axios.post(`${API_BASE}/auth/login`, {
        userId: userId.trim(),
        password,
      })

      const token = response.data.access_token || response.data.token
      if (!token) {
        throw new Error('Authentication failed: No token received')
      }

      let derivedOutletId = ''
      try {
        const payloadBase64 = token.split('.')[1]
        const decoded = JSON.parse(atob(payloadBase64))
        derivedOutletId = decoded.outletId || ''
      } catch {
        // Fallback if token payload cannot be decoded
      }

      await login(token, derivedOutletId)
      toast.success('Signed in to Onomex POS')
      navigate('/dashboard')
    } catch (err: any) {
      const message =
        err.response?.data?.message ||
        err.message ||
        'Login failed. Verify Username / Staff ID and password.'
      setError(message)
      toast.error(message)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'grid',
        placeItems: 'center',
        padding: 20,
        background: 'var(--bg)',
        color: 'var(--tx)',
        position: 'relative',
      }}
    >
      <button
        type="button"
        className="ib"
        onClick={toggleTheme}
        title={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        style={{ position: 'fixed', top: 20, right: 20 }}
      >
        <PosIcon name={isDark ? 'sun' : 'moon'} size={18} />
      </button>

      <div
        className="card"
        style={{
          width: 'min(440px, 100%)',
          padding: 28,
          margin: 0,
        }}
      >
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <div
            style={{
              width: 56,
              height: 56,
              margin: '0 auto 14px',
              display: 'grid',
              placeItems: 'center',
              borderRadius: 12,
              background: 'var(--prl)',
              color: 'var(--pr)',
            }}
          >
            <div style={{ width: 34, height: 34 }}>
              <BrandLogo />
            </div>
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0 }}>Onomex POS Terminal</h1>
          <p style={{ color: 'var(--mu)', fontSize: 13, marginTop: 6 }}>
            Sign in with your Username / Staff ID to continue
          </p>
        </div>

        {error && (
          <div
            style={{
              background: 'var(--rdb)',
              color: 'var(--rd)',
              padding: '10px 14px',
              borderRadius: 8,
              fontSize: 13,
              marginBottom: 14,
            }}
          >
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="fl">
          <label htmlFor="prov-user" style={{ marginTop: 0 }}>
            Username / Staff ID
          </label>
          <div className="inp">
            <PosIcon name="user" size={18} />
            <input
              id="prov-user"
              type="text"
              value={userId}
              onChange={(e) => setUserId(e.target.value)}
              placeholder="e.g. owner01 or staff01"
              autoComplete="username"
              disabled={loading}
            />
          </div>

          <label htmlFor="prov-pass">Password</label>
          <div className="inp" style={{ position: 'relative' }}>
            <PosIcon name="lock" size={18} />
            <input
              id="prov-pass"
              type={showPass ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              autoComplete="current-password"
              style={{ paddingRight: 44 }}
              disabled={loading}
            />
            <button
              type="button"
              onClick={() => setShowPass((p) => !p)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
              style={{
                position: 'absolute',
                right: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                border: 0,
                background: 'none',
                color: 'var(--mu)',
                padding: 4,
              }}
            >
              <PosIcon name="eye" size={18} />
            </button>
          </div>

          <button
            type="submit"
            className="btn"
            disabled={loading}
            style={{ width: '100%', marginTop: 22, padding: '13px 18px', fontSize: 15 }}
          >
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>
      </div>
    </div>
  )
}
