import { showError, showInfo, showSuccess } from '@/lib/notifications'
import type React from 'react'
import { useEffect, useState } from 'react'
import {
  type MediaFile,
  type MediaQuery,
  type SpotifyTrackResult,
  checkMediaUsage,
  deleteMedia,
  getMediaList,
  getSpotifyTrack,
  renameMedia,
  searchSpotifyTracks,
  updateMedia,
  uploadMedia,
} from '../../lib/admin-api'
import { getBackendResourceUrl } from '../../lib/env'
import {
  getOptimizedImageUrl,
  getOriginalImageUrl,
} from '../../lib/image-utils'

export default function MediaLibrary(): React.ReactElement {
  const [media, setMedia] = useState<MediaFile[]>([])
  const [loading, setLoading] = useState(true)
  const [pagination, setPagination] = useState({
    page: 1,
    limit: 50,
    total: 0,
    pages: 0,
  })
  const [filters, setFilters] = useState<MediaQuery>({
    type: 'image',
    page: 1,
    limit: 50,
  })
  const [selectedMedia, setSelectedMedia] = useState<MediaFile | null>(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [showRenameModal, setShowRenameModal] = useState(false)
  const [showEditModal, setShowEditModal] = useState(false)
  const [newFilename, setNewFilename] = useState('')
  const [editData, setEditData] = useState<Partial<MediaFile>>({})
  const [usageInfo, setUsageInfo] = useState<any>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadProgress, setUploadProgress] = useState(0)
  const [selectedSpotifyTrack, setSelectedSpotifyTrack] =
    useState<SpotifyTrackResult | null>(null)
  const [spotifyQuery, setSpotifyQuery] = useState('')
  const [spotifyResults, setSpotifyResults] = useState<SpotifyTrackResult[]>([])
  const [spotifySearching, setSpotifySearching] = useState(false)

  useEffect(() => {
    loadMedia()
  }, [filters])

  // Mientras haya videos procesándose en background, refresca la lista cada
  // 5s (silencioso, sin spinner de loading) hasta que todos queden listos —
  // así el thumbnail aparece solo, sin que el usuario tenga que recargar.
  const hasProcessingItems = media.some(
    m => m.processingStatus === 'processing',
  )
  useEffect(() => {
    if (!hasProcessingItems) return
    const intervalId = setInterval(() => {
      getMediaList(filters)
        .then(response => {
          setMedia(response.media)
          setPagination(response.pagination)
        })
        .catch(() => {})
    }, 5000)
    return () => clearInterval(intervalId)
  }, [hasProcessingItems, filters])

  // Esc cierra el modal más "superior" primero (editar > renombrar > eliminar > detalle),
  // en vez de no hacer nada como pasaba antes.
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (showEditModal) {
        setShowEditModal(false)
        setEditData({})
        setSpotifyQuery('')
        setSpotifyResults([])
        setSelectedSpotifyTrack(null)
      } else if (showRenameModal) {
        setShowRenameModal(false)
        setNewFilename('')
      } else if (showDeleteModal) {
        setShowDeleteModal(false)
        setUsageInfo(null)
      } else if (selectedMedia) {
        setSelectedMedia(null)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showEditModal, showRenameModal, showDeleteModal, selectedMedia])

  // Buscar canciones en Spotify a medida que el admin tipea (debounced)
  useEffect(() => {
    if (!spotifyQuery.trim()) {
      setSpotifyResults([])
      return
    }
    setSpotifySearching(true)
    const timeout = setTimeout(() => {
      searchSpotifyTracks(spotifyQuery)
        .then(setSpotifyResults)
        .catch(() => setSpotifyResults([]))
        .finally(() => setSpotifySearching(false))
    }, 350)
    return () => clearTimeout(timeout)
  }, [spotifyQuery])

  const handleSelectSpotifyTrack = (track: SpotifyTrackResult) => {
    setEditData({ ...editData, spotifyTrackId: track.id })
    setSelectedSpotifyTrack(track)
    setSpotifyQuery('')
    setSpotifyResults([])
  }

  const handleClearSpotifyTrack = () => {
    setEditData({ ...editData, spotifyTrackId: undefined })
    setSelectedSpotifyTrack(null)
  }

  const loadMedia = async () => {
    try {
      setLoading(true)
      const response = await getMediaList(filters)
      setMedia(response.media)
      setPagination(response.pagination)
    } catch (error: any) {
      console.error('Error loading media:', error)
      showError('Error al cargar medios')
    } finally {
      setLoading(false)
    }
  }

  const handleDelete = async () => {
    if (!selectedMedia) return

    try {
      // Verificar uso antes de eliminar
      const usage = await checkMediaUsage(selectedMedia._id)
      setUsageInfo(usage)

      if (usage.inUse) {
        showError(
          `No se puede eliminar: la imagen está en uso en ${usage.usedInPosts.length} post(s) y ${usage.usedInAlbums.length} álbum(es)`,
        )
        setShowDeleteModal(false)
        return
      }

      await deleteMedia(selectedMedia._id)
      showSuccess('Imagen eliminada correctamente')
      setShowDeleteModal(false)
      setSelectedMedia(null)
      loadMedia()
    } catch (error: any) {
      console.error('Error deleting media:', error)
      showError(error.message || 'Error al eliminar imagen')
    }
  }

  const handleRename = async () => {
    if (!selectedMedia || !newFilename.trim()) return

    try {
      await renameMedia(selectedMedia._id, newFilename.trim())
      showSuccess('Imagen renombrada correctamente')
      setShowRenameModal(false)
      setSelectedMedia(null)
      setNewFilename('')
      loadMedia()
    } catch (error: any) {
      console.error('Error renaming media:', error)
      showError(error.message || 'Error al renombrar imagen')
    }
  }

  const handleUpdate = async () => {
    if (!selectedMedia) return

    try {
      await updateMedia(selectedMedia._id, editData)
      showSuccess('Metadata actualizada correctamente')
      setShowEditModal(false)
      setSelectedMedia(null)
      setEditData({})
      setSpotifyQuery('')
      setSpotifyResults([])
      setSelectedSpotifyTrack(null)
      loadMedia()
    } catch (error: any) {
      console.error('Error updating media:', error)
      showError(error.message || 'Error al actualizar metadata')
    }
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return

    try {
      setUploading(true)
      setUploadProgress(0)
      const uploaded = await uploadMedia(
        file,
        { isPublic: filters.isPublic === true },
        setUploadProgress,
      )
      if (uploaded.processingStatus === 'processing') {
        showSuccess(
          'Video subido — procesando en segundo plano, aparece solo cuando termina',
        )
      } else {
        showSuccess('Archivo subido correctamente')
      }
      loadMedia()
    } catch (error: any) {
      console.error('Error uploading media:', error)
      showError(error.message || 'Error al subir el archivo')
    } finally {
      setUploading(false)
      setUploadProgress(0)
      if (e.target) e.target.value = ''
    }
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(2)} KB`
    return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  }

  const getImageUrl = (media: MediaFile): string => {
    if (media.type === 'video') {
      return media.thumbnailPath
        ? getOptimizedImageUrl(media.thumbnailPath, 200, 80)
        : ''
    }
    return getOptimizedImageUrl(media.url, 200, 80, media.orientation ?? 0)
  }

  const getVideoUrl = (media: MediaFile): string =>
    getBackendResourceUrl(media.url)

  const handleRotate = async (degrees: number) => {
    if (!selectedMedia) {
      showError('No hay imagen seleccionada')
      return
    }
    if (!selectedMedia._id) {
      showError('Imagen sin ID válido')
      console.error('[handleRotate] selectedMedia sin _id', selectedMedia)
      return
    }
    const current = selectedMedia.orientation ?? 0
    const newOrientation = (((current + degrees) % 360) + 360) % 360
    console.log('[handleRotate] start', {
      id: selectedMedia._id,
      filename: selectedMedia.filename,
      current,
      degrees,
      newOrientation,
    })
    showInfo(`Rotando ${degrees > 0 ? '+' : ''}${degrees}°...`)
    try {
      const updated = await updateMedia(selectedMedia._id, {
        orientation: newOrientation,
      })
      console.log('[handleRotate] success', {
        id: updated._id,
        orientation: updated.orientation,
      })
      showSuccess(
        `Orientación actualizada (${updated.orientation ?? newOrientation}°)`,
      )
      // Confiar en la respuesta del backend en lugar del state local con spread.
      setSelectedMedia(updated)
      loadMedia()
    } catch (error: any) {
      console.error('[handleRotate] failed', error)
      const detail = error?.message || error?.data?.message || 'desconocido'
      showError(`Error al rotar: ${detail}`)
    }
  }

  return (
    <div className='space-y-6'>
      {/* Header con filtros y upload */}
      <div className='flex flex-col sm:flex-row gap-4 items-start sm:items-center justify-between'>
        <div className='flex flex-wrap gap-2'>
          <select
            value={filters.type || 'image'}
            onChange={e =>
              setFilters({ ...filters, type: e.target.value, page: 1 })
            }
            className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white'
          >
            <option value='image'>Imágenes</option>
            <option value='video'>Videos</option>
            <option value='document'>Documentos</option>
          </select>
          <select
            value={
              filters.isPublic === undefined
                ? 'all'
                : filters.isPublic
                  ? 'public'
                  : 'private'
            }
            onChange={e => {
              const isPublic =
                e.target.value === 'all'
                  ? undefined
                  : e.target.value === 'public'
              setFilters({ ...filters, isPublic, page: 1 })
            }}
            className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white'
          >
            <option value='all'>Todos</option>
            <option value='public'>Públicos</option>
            <option value='private'>Privados</option>
          </select>
          <input
            type='text'
            placeholder='Buscar...'
            value={filters.search || ''}
            onChange={e =>
              setFilters({
                ...filters,
                search: e.target.value || undefined,
                page: 1,
              })
            }
            className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400'
          />
        </div>
        <label className='relative cursor-pointer overflow-hidden rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50'>
          {uploading && (
            <div
              className='absolute inset-y-0 left-0 bg-indigo-800/60 transition-[width] duration-150'
              style={{ width: `${uploadProgress}%` }}
              aria-hidden='true'
            />
          )}
          <span className='relative'>
            {uploading ? `Subiendo... ${uploadProgress}%` : 'Subir Archivo'}
          </span>
          <input
            type='file'
            accept='image/*,video/*'
            onChange={handleFileUpload}
            disabled={uploading}
            className='hidden'
          />
        </label>
      </div>

      {/* Grid de imágenes */}
      {loading ? (
        <div className='text-center text-gray-500 dark:text-gray-400'>
          Cargando...
        </div>
      ) : media.length === 0 ? (
        <div className='text-center text-gray-500 dark:text-gray-400'>
          No hay medios disponibles
        </div>
      ) : (
        <>
          <div className='grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4'>
            {media.map(item => (
              <div
                key={item._id}
                className='group relative aspect-square rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 cursor-pointer hover:shadow-lg transition-shadow'
                onClick={() => setSelectedMedia(item)}
              >
                {item.type === 'video' &&
                item.processingStatus === 'processing' ? (
                  // Sin thumbnailPath todavía, getImageUrl() devuelve '' — un <img src="">
                  // no dispara onError (no es un request fallido), así que el navegador
                  // termina mostrando el alt como texto crudo pisando la card. Mejor
                  // mostrar directamente el estado real en vez de depender del <img>.
                  <div className='flex h-full w-full flex-col items-center justify-center gap-2 bg-gray-200 dark:bg-gray-700'>
                    <svg
                      className='h-6 w-6 animate-spin text-gray-500 dark:text-gray-400'
                      fill='none'
                      viewBox='0 0 24 24'
                      aria-hidden
                    >
                      <circle
                        className='opacity-25'
                        cx='12'
                        cy='12'
                        r='10'
                        stroke='currentColor'
                        strokeWidth='4'
                      />
                      <path
                        className='opacity-75'
                        fill='currentColor'
                        d='M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z'
                      />
                    </svg>
                    <span className='text-xs text-gray-500 dark:text-gray-400'>
                      Procesando…
                    </span>
                  </div>
                ) : item.type === 'video' &&
                  item.processingStatus === 'failed' ? (
                  <div
                    className='flex h-full w-full flex-col items-center justify-center gap-1 bg-red-50 px-2 text-center dark:bg-red-900/20'
                    title={item.processingError}
                  >
                    <svg
                      className='h-6 w-6 text-red-500 dark:text-red-400'
                      fill='none'
                      stroke='currentColor'
                      viewBox='0 0 24 24'
                      aria-hidden
                    >
                      <path
                        strokeLinecap='round'
                        strokeLinejoin='round'
                        strokeWidth={2}
                        d='M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z'
                      />
                    </svg>
                    <span className='text-xs text-red-600 dark:text-red-400'>
                      Error al procesar
                    </span>
                  </div>
                ) : (
                  <img
                    src={getImageUrl(item)}
                    alt={item.alt || item.originalName}
                    className='w-full h-full object-cover'
                    onError={e => {
                      const img = e.target as HTMLImageElement
                      img.onerror = null
                      img.src = '/default-avatar.svg'
                    }}
                  />
                )}
                {item.type === 'video' &&
                  item.processingStatus !== 'processing' &&
                  item.processingStatus !== 'failed' && (
                    <div className='absolute inset-0 flex items-center justify-center pointer-events-none'>
                      <div className='flex h-8 w-8 items-center justify-center rounded-full bg-black/50'>
                        <svg
                          className='h-4 w-4 text-white translate-x-0.5'
                          fill='currentColor'
                          viewBox='0 0 24 24'
                          aria-hidden
                        >
                          <path d='M8 5v14l11-7z' />
                        </svg>
                      </div>
                    </div>
                  )}
                <div className='absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-colors flex items-center justify-center opacity-0 group-hover:opacity-100'>
                  <div className='text-white text-sm font-medium'>
                    {item.originalName}
                  </div>
                </div>
                {item.isPublic && (
                  <div className='absolute top-2 right-2 bg-green-500 text-white text-xs px-2 py-1 rounded'>
                    Público
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Paginación */}
          {pagination.pages > 1 && (
            <div className='flex items-center justify-between border-t border-gray-200 px-4 py-3 dark:border-gray-700'>
              <div className='text-sm text-gray-700 dark:text-gray-300'>
                Mostrando {(pagination.page - 1) * pagination.limit + 1} a{' '}
                {Math.min(pagination.page * pagination.limit, pagination.total)}{' '}
                de {pagination.total}
              </div>
              <div className='flex gap-2'>
                <button
                  onClick={() =>
                    setFilters({ ...filters, page: pagination.page - 1 })
                  }
                  disabled={pagination.page === 1}
                  className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
                >
                  Anterior
                </button>
                <button
                  onClick={() =>
                    setFilters({ ...filters, page: pagination.page + 1 })
                  }
                  disabled={pagination.page >= pagination.pages}
                  className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
                >
                  Siguiente
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Modal de detalles/acciones */}
      {selectedMedia && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50'>
          <div className='bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-2xl w-full mx-4 max-h-[90vh] overflow-y-auto'>
            <div className='p-6'>
              <div className='flex justify-between items-start mb-4'>
                <h3 className='text-lg font-semibold text-gray-900 dark:text-white'>
                  {selectedMedia.originalName}
                </h3>
                <button
                  onClick={() => {
                    setSelectedMedia(null)
                    setShowDeleteModal(false)
                    setShowRenameModal(false)
                    setShowEditModal(false)
                  }}
                  className='text-gray-400 hover:text-gray-600 dark:hover:text-gray-300'
                >
                  ✕
                </button>
              </div>

              {selectedMedia.type === 'video' ? (
                // biome-ignore lint/a11y/useMediaCaption: video subido por el usuario, no hay pista de subtítulos disponible
                <video
                  key={selectedMedia._id}
                  src={getVideoUrl(selectedMedia)}
                  poster={
                    selectedMedia.thumbnailPath
                      ? getOptimizedImageUrl(selectedMedia.thumbnailPath, 800)
                      : undefined
                  }
                  controls
                  className='w-full rounded-lg mb-4'
                />
              ) : (
                <img
                  key={`${selectedMedia._id}-${selectedMedia.orientation ?? 0}`}
                  src={getOriginalImageUrl(
                    selectedMedia.url,
                    selectedMedia.orientation ?? 0,
                  )}
                  alt={selectedMedia.alt || selectedMedia.originalName}
                  className='w-full rounded-lg mb-4'
                />
              )}

              <div className='space-y-2 text-sm text-gray-600 dark:text-gray-400 mb-4'>
                <div>
                  <strong>Tamaño:</strong> {formatFileSize(selectedMedia.size)}
                </div>
                <div>
                  <strong>Tipo:</strong> {selectedMedia.mimeType}
                </div>
                {selectedMedia.width && selectedMedia.height && (
                  <div>
                    <strong>Dimensiones:</strong> {selectedMedia.width} ×{' '}
                    {selectedMedia.height}
                  </div>
                )}
                <div>
                  <strong>Subido:</strong>{' '}
                  {selectedMedia.createdAt
                    ? new Date(selectedMedia.createdAt).toLocaleDateString()
                    : 'N/A'}
                </div>
              </div>

              <div className='flex flex-wrap gap-2'>
                {selectedMedia.type !== 'video' && (
                  <div className='flex gap-1' title='Girar imagen'>
                    <button
                      onClick={() => handleRotate(-90)}
                      className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
                      title='Girar 90° izquierda'
                    >
                      ↶ 90°
                    </button>
                    <button
                      onClick={() => handleRotate(90)}
                      className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
                      title='Girar 90° derecha'
                    >
                      ↷ 90°
                    </button>
                    <button
                      onClick={() => handleRotate(180)}
                      className='rounded-md border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-300 dark:hover:bg-gray-600'
                      title='Voltear 180°'
                    >
                      ⟲ 180°
                    </button>
                  </div>
                )}
                <button
                  onClick={() => {
                    setEditData({
                      alt: selectedMedia.alt || '',
                      description: selectedMedia.description || '',
                      isPublic: selectedMedia.isPublic,
                      spotifyTrackId: selectedMedia.spotifyTrackId || '',
                    })
                    setSpotifyQuery('')
                    setSpotifyResults([])
                    setSelectedSpotifyTrack(null)
                    if (selectedMedia.spotifyTrackId) {
                      getSpotifyTrack(selectedMedia.spotifyTrackId).then(
                        setSelectedSpotifyTrack,
                      )
                    }
                    setShowEditModal(true)
                  }}
                  className='rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700'
                >
                  Editar
                </button>
                <button
                  onClick={() => {
                    setNewFilename(selectedMedia.filename)
                    setShowRenameModal(true)
                  }}
                  className='rounded-md bg-gray-600 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700'
                >
                  Renombrar
                </button>
                <button
                  onClick={() => setShowDeleteModal(true)}
                  className='rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700'
                >
                  Eliminar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de eliminar */}
      {showDeleteModal && selectedMedia && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50'>
          <div className='bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 p-6'>
            <h3 className='text-lg font-semibold text-gray-900 dark:text-white mb-4'>
              ¿Eliminar imagen?
            </h3>
            <p className='text-sm text-gray-600 dark:text-gray-400 mb-4'>
              Esta acción no se puede deshacer. La imagen será eliminada
              permanentemente.
            </p>
            {usageInfo?.inUse && (
              <div className='bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-md p-3 mb-4'>
                <p className='text-sm text-yellow-800 dark:text-yellow-400'>
                  <strong>Advertencia:</strong> Esta imagen está en uso en:
                </p>
                {usageInfo.usedInPosts.length > 0 && (
                  <p className='text-sm text-yellow-800 dark:text-yellow-400 mt-1'>
                    Posts: {usageInfo.usedInPosts.join(', ')}
                  </p>
                )}
                {usageInfo.usedInAlbums.length > 0 && (
                  <p className='text-sm text-yellow-800 dark:text-yellow-400 mt-1'>
                    Álbumes: {usageInfo.usedInAlbums.join(', ')}
                  </p>
                )}
              </div>
            )}
            <div className='flex gap-2 justify-end'>
              <button
                onClick={() => {
                  setShowDeleteModal(false)
                  setUsageInfo(null)
                }}
                className='rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
              >
                Cancelar
              </button>
              <button
                onClick={handleDelete}
                className='rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700'
              >
                Eliminar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de renombrar */}
      {showRenameModal && selectedMedia && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50'>
          <div className='bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 p-6'>
            <h3 className='text-lg font-semibold text-gray-900 dark:text-white mb-4'>
              Renombrar imagen
            </h3>
            <input
              type='text'
              value={newFilename}
              onChange={e => setNewFilename(e.target.value)}
              className='w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400 mb-4'
              placeholder='Nuevo nombre'
            />
            <div className='flex gap-2 justify-end'>
              <button
                onClick={() => {
                  setShowRenameModal(false)
                  setNewFilename('')
                }}
                className='rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
              >
                Cancelar
              </button>
              <button
                onClick={handleRename}
                className='rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700'
              >
                Renombrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de editar */}
      {showEditModal && selectedMedia && (
        <div className='fixed inset-0 z-50 flex items-center justify-center bg-black/50'>
          <div className='bg-white dark:bg-gray-800 rounded-lg shadow-xl max-w-md w-full mx-4 p-6'>
            <h3 className='text-lg font-semibold text-gray-900 dark:text-white mb-4'>
              Editar metadata
            </h3>
            <div className='space-y-4'>
              <div>
                <label className='block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'>
                  Texto alternativo (alt)
                </label>
                <input
                  type='text'
                  value={editData.alt || ''}
                  onChange={e =>
                    setEditData({ ...editData, alt: e.target.value })
                  }
                  className='w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400'
                />
              </div>
              <div>
                <label className='block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'>
                  Descripción
                </label>
                <textarea
                  value={editData.description || ''}
                  onChange={e =>
                    setEditData({ ...editData, description: e.target.value })
                  }
                  rows={3}
                  className='w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400'
                />
              </div>
              <div className='relative'>
                <label className='block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'>
                  Canción de Spotify (opcional)
                </label>

                {editData.spotifyTrackId && selectedSpotifyTrack ? (
                  <div className='flex items-center gap-3 rounded-md border border-gray-300 bg-white px-3 py-2 dark:border-gray-600 dark:bg-gray-700'>
                    {selectedSpotifyTrack.coverUrl ? (
                      <img
                        src={selectedSpotifyTrack.coverUrl}
                        alt=''
                        className='h-10 w-10 shrink-0 rounded object-cover'
                      />
                    ) : (
                      <span className='text-xl'>🎵</span>
                    )}
                    <div className='min-w-0 flex-1'>
                      <p className='truncate text-sm font-medium text-gray-900 dark:text-white'>
                        {selectedSpotifyTrack.name}
                      </p>
                      <p className='truncate text-xs text-gray-500 dark:text-gray-400'>
                        {selectedSpotifyTrack.artist}
                      </p>
                    </div>
                    <button
                      type='button'
                      onClick={handleClearSpotifyTrack}
                      className='shrink-0 rounded-md px-2 py-1 text-xs font-medium text-gray-500 hover:bg-gray-100 hover:text-red-600 dark:text-gray-400 dark:hover:bg-gray-600'
                    >
                      Quitar
                    </button>
                  </div>
                ) : editData.spotifyTrackId ? (
                  <div className='flex items-center gap-3 rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-500 dark:border-gray-600 dark:bg-gray-700 dark:text-gray-400'>
                    Cargando canción…
                  </div>
                ) : (
                  <>
                    <input
                      type='text'
                      value={spotifyQuery}
                      onChange={e => setSpotifyQuery(e.target.value)}
                      placeholder='Buscá por título o artista…'
                      className='w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm placeholder:text-gray-400 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white dark:placeholder-gray-400'
                    />
                    {spotifySearching && (
                      <p className='mt-1 text-xs text-gray-500 dark:text-gray-400'>
                        Buscando…
                      </p>
                    )}
                    {spotifyResults.length > 0 && (
                      <ul className='absolute z-10 mt-1 max-h-60 w-full overflow-y-auto rounded-md border border-gray-300 bg-white shadow-lg dark:border-gray-600 dark:bg-gray-700'>
                        {spotifyResults.map(track => (
                          <li key={track.id}>
                            <button
                              type='button'
                              onClick={() => handleSelectSpotifyTrack(track)}
                              className='flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-gray-100 dark:hover:bg-gray-600'
                            >
                              {track.coverUrl ? (
                                <img
                                  src={track.coverUrl}
                                  alt=''
                                  className='h-9 w-9 shrink-0 rounded object-cover'
                                />
                              ) : (
                                <span className='text-lg'>🎵</span>
                              )}
                              <div className='min-w-0'>
                                <p className='truncate text-sm font-medium text-gray-900 dark:text-white'>
                                  {track.name}
                                </p>
                                <p className='truncate text-xs text-gray-500 dark:text-gray-400'>
                                  {track.artist}
                                </p>
                              </div>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}
                <p className='mt-1 text-xs text-gray-500 dark:text-gray-400'>
                  Se reproduce al abrir la foto en la galería pública.
                </p>
              </div>
              <div>
                <label className='flex items-center gap-2'>
                  <input
                    type='checkbox'
                    checked={editData.isPublic || false}
                    onChange={e =>
                      setEditData({ ...editData, isPublic: e.target.checked })
                    }
                    className='rounded border-gray-300 text-indigo-600 focus:ring-indigo-500'
                  />
                  <span className='text-sm font-medium text-gray-700 dark:text-gray-300'>
                    Público (visible en galería)
                  </span>
                </label>
              </div>
            </div>
            <div className='flex gap-2 justify-end mt-4'>
              <button
                onClick={() => {
                  setShowEditModal(false)
                  setEditData({})
                  setSpotifyQuery('')
                  setSpotifyResults([])
                  setSelectedSpotifyTrack(null)
                }}
                className='rounded-md border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'
              >
                Cancelar
              </button>
              <button
                onClick={handleUpdate}
                className='rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700'
              >
                Guardar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
