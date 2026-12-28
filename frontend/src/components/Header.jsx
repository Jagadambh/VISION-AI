import React from 'react';
import {
  Contrast,
  Download,
  RefreshCw,
  Settings,
  Wifi,
  WifiOff,
} from 'lucide-react';

export function Header({
  backendStatus,
  onRetryHealth,
  highContrast,
  onToggleHighContrast,
  onOpenSettings,
  canInstallPwa,
  onInstallPwa,
}) {
  const statusConfig = {
    online: {
      label: 'AI Ready',
      className: 'status-pill--online',
      Icon: Wifi,
    },
    offline: {
      label: 'Backend Offline',
      className: 'status-pill--offline',
      Icon: WifiOff,
    },
    checking: {
      label: 'Connecting…',
      className: 'status-pill--checking',
      Icon: RefreshCw,
    },
  }[backendStatus] || {
    label: 'Checking…',
    className: 'status-pill--checking',
    Icon: RefreshCw,
  };

  const StatusIcon = statusConfig.Icon;

  return (
    <header className="vm-header" role="banner">
      <div className="vm-header__brand">
        <div className="vm-logo" aria-hidden="true">
          <svg viewBox="0 0 64 64" width="40" height="40" fill="none">
            <rect width="64" height="64" rx="16" fill="url(#vmGradBg)" />
            <defs>
              <linearGradient id="vmGradBg" x1="0" y1="0" x2="64" y2="64">
                <stop offset="0%" stopColor="#0e244c" />
                <stop offset="100%" stopColor="#07122b" />
              </linearGradient>
              <linearGradient id="vmGradStroke" x1="8" y1="16" x2="56" y2="48">
                <stop offset="0%" stopColor="#22d3ee" />
                <stop offset="100%" stopColor="#0ea5e9" />
              </linearGradient>
            </defs>
            <path
              d="M9 32C15 19 24 15 32 15C40 15 49 19 55 32C49 45 40 49 32 49C24 49 15 45 9 32Z"
              stroke="url(#vmGradStroke)"
              strokeWidth="4"
              strokeLinejoin="round"
            />
            <circle cx="32" cy="32" r="9.5" stroke="url(#vmGradStroke)" strokeWidth="3.5" />
            <circle cx="32" cy="32" r="4" fill="#22d3ee" />
            <circle cx="35.5" cy="28.5" r="1.4" fill="#e0f2fe" />
          </svg>
        </div>
        <div>
          <h1 className="vm-title">VisionMate</h1>
          <p className="vm-subtitle">AI Visual Assistive System</p>
        </div>
      </div>

      <div className="vm-header__actions">
        <button
          type="button"
          className={`status-pill ${statusConfig.className}`}
          onClick={onRetryHealth}
          aria-label={`Backend status: ${statusConfig.label}. Activate to recheck connection.`}
          title="Click to check backend connection"
        >
          <StatusIcon
            size={16}
            className={backendStatus === 'checking' ? 'spin' : ''}
            aria-hidden="true"
          />
          <span className="status-pill__text">{statusConfig.label}</span>
        </button>

        {canInstallPwa && (
          <button
            type="button"
            className="icon-btn icon-btn--accent"
            onClick={onInstallPwa}
            aria-label="Install VisionMate app on this device"
            title="Install app"
          >
            <Download size={20} aria-hidden="true" />
            <span className="hide-xs">Install</span>
          </button>
        )}

        <button
          type="button"
          className={`icon-btn ${highContrast ? 'icon-btn--active' : ''}`}
          onClick={onToggleHighContrast}
          aria-pressed={highContrast}
          aria-label={highContrast ? 'Disable high contrast mode' : 'Enable high contrast mode'}
          title="Toggle high contrast"
        >
          <Contrast size={20} aria-hidden="true" />
        </button>

        <button
          type="button"
          className="icon-btn"
          onClick={onOpenSettings}
          aria-label="Open accessibility and detection settings"
          title="Settings"
        >
          <Settings size={20} aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
