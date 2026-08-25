// src/screens/LegalScreen.jsx
// QA-001: Legal document uploads now use the real upload flow.

import { useState, useMemo, useEffect } from 'react'
import {
  ChevronDown, CheckCircle2, AlertTriangle, FileText, Lock, Clock, FileEdit,
  Archive, XCircle, Building2, Wallet, Users, ShieldCheck, Scale, ArrowRight,
  Globe, Star, Briefcase, Languages, TrendingUp, FileCheck, AlertCircle
} from 'lucide-react'
import { getLocalizedLabels } from '../lib/localization'
import AgentModal from '../components/AgentModal'
import { useToast } from '../lib/ToastContext'
import { documentsApi } from '../lib/api'
import { calculateScore } from '../lib/governanceScore'
import { getSignedUrlByPath } from '../lib/storage'
import { getCountryDocuments } from '../data/country-documents'
import { getCategoryAccess, hasAgentAccess } from '../data/pricing'
import { useAuth } from '../hooks/useAuth'
import DocumentCard from '../components/legal/DocumentCard'
import DocumentFilters from '../components/legal/DocumentFilters'
import DocumentUpload from '../components/legal/DocumentUpload'
import DocumentPreview from '../components/legal/DocumentPreview'
import { Card, Badge, Button, Spinner, Modal } from '../components/ui'

const CATEGORY_ICONS = { Building2, Wallet, Users, ShieldCheck, Scale }

function healthColor(score) {
  const numScore = typeof score === 'number' ? score : 0
  if (numScore >= 70) return { bar: 'bg-emerald-500', label: 'Venture-Grade' }
  if (numScore >= 41) return { bar: 'bg-amber-500', label: 'Building' }
  return { bar: 'bg-rose-500', label: 'Early Stage' }
}

export default function LegalScreen({
  country = 'Nigeria',
  companyName,
  onAgentRequest,
  currentPlan = 'growth',
  onNavigateBilling,
  companyId,
}) {
  const { company, user, profile } = useAuth()
  const activeCompanyId = companyId || company?.id || null
  const [docs, setDocs] = useState([])
  const [openCats, setOpenCats] = useState({})
  const [agentTarget, setAgentTarget] = useState(null)
  const [templateModal, setTemplateModal] = useState(null)
  const [signedUrls, setSignedUrls] = useState({})
  const [previewDoc, setPreviewDoc] = useState(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [selectedStatus, setSelectedStatus] = useState('')
  const [selectedCritical, setSelectedCritical] = useState(false)
  const [showAgentMarketplace, setShowAgentMarketplace] = useState(false)
  const [availableAgents, setAvailableAgents] = useState([])
  const [loadingAgents, setLoadingAgents] = useState(false)
  const [selectedAgentForHire, setSelectedAgentForHire] = useState(null)
  const [countryDocData, setCountryDocData] = useState(null)
  const [countryCategories, setCountryCategories] = useState([])
  const [countryDocumentTemplates, setCountryDocumentTemplates] = useState([])
  const [uploadTarget, setUploadTarget] = useState(null)
  const [isUploading, setIsUploading] = useState(false)

  const { toast } = useToast()
  const regulatoryItems = getLocalizedLabels(country)
  const hasAgentAccessPlan = hasAgentAccess(currentPlan, country)

  useEffect(() => {
    const countryData = getCountryDocuments(country)
    setCountryDocData(countryData)
    setCountryCategories(countryData?.categories || [])
    setCountryDocumentTemplates(countryData?.documents || [])

    const initialOpen = {}
    ;(countryData?.categories || []).forEach((cat, index) => {
      initialOpen[cat.id] = index < 2
    })
    setOpenCats(initialOpen)
  }, [country])

  const loadDocuments = async () => {
    if (!activeCompanyId) {
      setDocs(countryDocumentTemplates.map((d) => ({
        ...d,
        status: 'missing',
        fileName: null,
        tier: d.category,
      })))
      setSignedUrls({})
      return
    }

    try {
      const { data, error } = await documentsApi.list(activeCompanyId)
      if (error) throw error

      const storedDocs = data || []
      const mergedDocs = countryDocumentTemplates.map((template) => {
        const userDoc = storedDocs.find((d) => d.label === template.label)
        return {
          id: userDoc?.id || template.id,
          label: template.label,
          tier: template.category,
          status: userDoc?.status || 'missing',
          fileName: userDoc?.file_name || null,
          fileUrl: userDoc?.file_url || null,
          critical: template.critical || false,
          rejectReason: userDoc?.reject_reason || null,
        }
      })
      setDocs(mergedDocs)

      const urls = {}
      await Promise.all(storedDocs.map(async (doc) => {
        if (!doc.file_url) return
        try {
          const url = await getSignedUrlByPath(doc.file_url, 60)
          if (url) urls[doc.id] = url
        } catch (err) {
          console.warn('Failed to create signed document URL', err)
        }
      }))
      setSignedUrls(urls)
    } catch (err) {
      console.error('Failed to fetch documents:', err)
      toast(err?.message || 'Failed to load documents', 'error')
    }
  }

  useEffect(() => {
    if (countryDocumentTemplates.length > 0) loadDocuments()
  }, [activeCompanyId, countryDocumentTemplates])

  const loadAvailableAgents = async () => {
    setLoadingAgents(true)
    // This remains demo data and is intentionally left for a later audit item.
    setAvailableAgents([
      { id: '1', name: 'Tunde Bakare', country: 'Nigeria', experience_years: 8, rating: 4.9, specialties: ['Corporate Law', 'Tax', 'SCUML'], languages: ['English', 'Yoruba'], hourly_rate: 15000, currency: 'NGN' },
      { id: '2', name: 'Chidi Okafor', country: 'Nigeria', experience_years: 6, rating: 4.8, specialties: ['CAC Filing', 'Annual Returns', 'Corporate Governance'], languages: ['English', 'Igbo'], hourly_rate: 12000, currency: 'NGN' },
    ])
    setLoadingAgents(false)
  }

  const handleHireAgent = async (agent, doc) => {
    if (!doc) {
      toast('Please select a document to assign to the agent.', 'error')
      return
    }
    toast(`Agent ${agent.name} assigned to ${doc.label}! (Demo)`, 'success')
    setShowAgentMarketplace(false)
    setSelectedAgentForHire(null)
  }

  const accessibleCats = useMemo(
    () => getCategoryAccess(currentPlan, country),
    [currentPlan, country]
  )

  const toggleCat = (id) => setOpenCats((p) => ({ ...p, [id]: !p[id] }))

  // QA-001: clicking Upload now opens a real upload modal. No state is changed here.
  const handleUpload = (docId) => {
    const doc = docs.find((d) => d.id === docId)
    if (!doc) return
    if (!activeCompanyId) {
      toast('A company is required before documents can be uploaded.', 'error')
      return
    }
    setUploadTarget(doc)
  }

  // QA-001: success is shown only after documentsApi.upload persists the file and record.
  const handleFilesUpload = async (files) => {
    if (!uploadTarget) throw new Error('No document selected')
    if (!activeCompanyId) throw new Error('No company selected')

    setIsUploading(true)
    try {
      for (const file of files) {
        const { data, error } = await documentsApi.upload(file, {
          company_id: activeCompanyId,
          label: uploadTarget.label,
          category: uploadTarget.tier,
          uploaded_by: profile?.full_name || user?.email || 'User',
        })
        if (error) throw new Error(error.message || 'Upload failed')
        if (!data) throw new Error('Upload completed without a document record')
      }

      await loadDocuments()
      setUploadTarget(null)
      toast(`Document uploaded: ${uploadTarget.label}`, 'success')
    } catch (err) {
      console.error('Upload error:', err)
      toast(err?.message || 'Failed to upload document', 'error')
      throw err
    } finally {
      setIsUploading(false)
    }
  }

  const handleApproveDraft = async (docId) => {
    try {
      const { error } = await documentsApi.updateStatus(docId, 'awaiting')
      if (error) throw error
      await loadDocuments()
      toast('Draft approved and pushed to vault.', 'success')
    } catch (err) {
      console.error('Approve draft error:', err)
      toast(err?.message || 'Failed to approve draft', 'error')
    }
  }

  // Re-upload uses the same real file flow instead of changing state locally.
  const handleReupload = (docId) => handleUpload(docId)

  const handleAgentRequest = async (payload) => {
    try {
      await onAgentRequest?.(payload)
      toast(`Agent request submitted for: ${payload.docName}`, 'success')
    } catch (err) {
      console.error('Agent request error:', err)
      toast('Failed to submit agent request', 'error')
    }
  }

  const filterDocs = (docsToFilter) => docsToFilter.filter((doc) => {
    if (searchQuery && !doc.label.toLowerCase().includes(searchQuery.toLowerCase())) return false
    if (selectedCategory && doc.tier !== selectedCategory) return false
    if (selectedStatus && doc.status !== selectedStatus) return false
    if (selectedCritical && !doc.critical) return false
    return true
  })

  const { healthScore, categoryBreakdown } = useMemo(() => {
    if (!docs.length) {
      return {
        healthScore: 0,
        categoryBreakdown: countryCategories.map((c) => ({ key: c.id, label: c.name || 'Unknown', value: 0 })),
      }
    }

    try {
      const result = calculateScore(docs.map((d) => ({ category: d.tier, status: d.status })))
      const score = typeof result === 'number' ? result : result?.overall || result?.score || 0
      const breakdown = countryCategories.map((cat) => {
        const catDocs = docs.filter((d) => d.tier === cat.id)
        const good = catDocs.filter((d) => ['uploaded', 'awaiting', 'verified'].includes(d.status)).length
        return {
          key: cat.id,
          label: cat.name,
          value: catDocs.length ? Math.round((good / catDocs.length) * 100) : 0,
        }
      })
      return { healthScore: Number(score), categoryBreakdown: breakdown }
    } catch (err) {
      console.error('Error calculating health score:', err)
      return { healthScore: 0, categoryBreakdown: [] }
    }
  }, [docs, countryCategories])

  const hc = healthColor(healthScore)
  const missingCount = docs.filter((d) => d.status === 'missing').length
  const uploadedCount = docs.filter((d) => ['uploaded', 'awaiting', 'verified'].includes(d.status)).length
  const totalDocs = docs.length

  if (!countryCategories.length) {
    return <div className="p-8 text-center"><Spinner size="lg" /></div>
  }

  return (
    <div className="p-4 sm:p-8 lg:p-10 space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Legal & Compliance</h1>
          <p className="text-sm text-muted mt-1 flex items-center gap-2">
            <Globe size={14} className="text-muted" />
            {countryDocData?.name || country} · {countryDocData?.totalDocuments || 0} documents
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant={healthScore >= 70 ? 'success' : healthScore >= 41 ? 'warning' : 'error'} size="lg">
            <TrendingUp size={14} className="mr-1" /> {healthScore}% Health Score
          </Badge>
          <Badge variant="primary" size="lg">
            <FileCheck size={14} className="mr-1" /> {uploadedCount}/{totalDocs} Uploaded
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="p-4 text-center"><p className="text-2xl font-bold text-ink">{totalDocs}</p><p className="text-xs text-muted">Total Documents</p></Card>
        <Card className="p-4 text-center border-l-4 border-l-success"><p className="text-2xl font-bold text-success">{uploadedCount}</p><p className="text-xs text-muted">Uploaded</p></Card>
        <Card className="p-4 text-center border-l-4 border-l-error"><p className="text-2xl font-bold text-error">{missingCount}</p><p className="text-xs text-muted">Missing</p></Card>
        <Card className="p-4 text-center"><p className="text-2xl font-bold text-ink">{healthScore}%</p><p className="text-xs text-muted">Health Score</p></Card>
      </div>

      <DocumentFilters
        searchQuery={searchQuery}
        selectedCategory={selectedCategory}
        selectedStatus={selectedStatus}
        selectedCritical={selectedCritical}
        onSearchChange={setSearchQuery}
        onFilterChange={({ category, status, critical }) => {
          setSelectedCategory(category || '')
          setSelectedStatus(status || '')
          setSelectedCritical(Boolean(critical))
        }}
      />

      <Card className="p-6">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-ink">Governance Health Score</h3>
          <Badge variant={healthScore >= 70 ? 'success' : healthScore >= 41 ? 'warning' : 'error'}>{hc.label}</Badge>
        </div>
        <div className="w-full h-2.5 bg-neutral-100 rounded-full overflow-hidden"><div className={`h-full rounded-full transition-all duration-500 ${hc.bar}`} style={{ width: `${healthScore}%` }} /></div>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mt-4">
          {categoryBreakdown.map((c) => <div key={c.key}><div className="flex items-center justify-between"><span className="text-[10px] font-semibold uppercase tracking-wider text-muted">{c.label}</span><span className="text-xs font-mono text-ink">{c.value}%</span></div><div className="w-full h-1 bg-neutral-100 rounded-full mt-1"><div className={`h-full rounded-full ${healthColor(c.value).bar}`} style={{ width: `${c.value}%` }} /></div></div>)}
        </div>
      </Card>

      <div>
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted mb-3">Regulatory Identifiers ({country})</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {regulatoryItems?.map((item) => <div key={item.id} className="flex items-center justify-between p-3 bg-neutral-50 rounded-lg border border-neutral-100"><span className="text-sm text-ink">{item.label}</span><Badge variant={item.status === 'ok' ? 'success' : 'default'} size="sm">{item.value || (item.status === 'ok' ? 'Verified' : 'Pending')}</Badge></div>)}
        </div>
      </div>

      {missingCount > 0 && <div className="flex items-start gap-3 p-4 bg-amber-50 border border-amber-200 rounded-lg"><AlertCircle size={18} className="text-amber-600 shrink-0 mt-0.5" /><div><p className="text-sm font-semibold text-amber-800">{missingCount} document{missingCount > 1 ? 's' : ''} missing</p><p className="text-xs text-amber-700">Upload the required documents to improve your governance score and investor readiness.</p></div></div>}

      {countryCategories.map((cat) => {
        const catDocs = docs.filter((d) => d.tier === cat.id)
        const filteredDocs = filterDocs(catDocs)
        const isOpen = openCats[cat.id] || false
        const isLocked = !accessibleCats.includes(cat.id)
        const CatIcon = CATEGORY_ICONS[cat.icon] || FileText
        const catUploaded = catDocs.filter((d) => ['uploaded', 'awaiting', 'verified'].includes(d.status)).length

        return <div key={cat.id} className="border border-neutral-200 rounded-xl overflow-hidden bg-white">
          <button onClick={() => toggleCat(cat.id)} className="w-full flex items-center justify-between p-4 hover:bg-neutral-50 transition-colors">
            <div className="flex items-center gap-3"><div className="w-8 h-8 bg-brand-soft rounded-lg flex items-center justify-center"><CatIcon size={16} className="text-brand" /></div><div className="text-left"><h3 className="text-sm font-semibold text-ink flex items-center gap-2">{cat.name}{isLocked && <Lock size={12} className="text-muted" />}</h3><p className="text-xs text-muted">{catUploaded} of {catDocs.length} uploaded</p></div></div>
            <ChevronDown size={18} className={`text-muted transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
          {isOpen && <div className="p-4 pt-0 border-t border-neutral-100">
            {isLocked ? <div className="flex flex-col items-center justify-center py-8 text-center"><Lock size={32} className="text-muted mb-3" /><p className="text-sm font-semibold text-ink">Upgrade to unlock this category</p><p className="text-xs text-muted mt-1 max-w-sm">{cat.name} documents are available on higher plans.</p><Button variant="primary" size="sm" className="mt-4" onClick={() => onNavigateBilling?.()}>Upgrade Plan <ArrowRight size={14} className="ml-1" /></Button></div>
              : filteredDocs.length === 0 ? <div className="text-center py-8"><FileText size={28} className="text-neutral-300 mx-auto mb-2" /><p className="text-sm text-muted">No documents in this category</p></div>
              : <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">{filteredDocs.map((doc) => <DocumentCard key={doc.id} document={doc} onUpload={() => handleUpload(doc.id)} onView={() => setPreviewDoc(doc)} onRequestAgent={() => { if (hasAgentAccessPlan) { setSelectedAgentForHire(doc); loadAvailableAgents(); setShowAgentMarketplace(true) } else toast('Agent access requires a Growth or Enterprise plan.', 'warning') }} signedUrl={signedUrls[doc.id]} onApprove={() => handleApproveDraft(doc.id)} onReupload={() => handleReupload(doc.id)} />)}</div>}
          </div>}
        </div>
      })}

      <Modal open={!!uploadTarget} onClose={() => !isUploading && setUploadTarget(null)} title={`Upload ${uploadTarget?.label || 'Document'}`} description="Select a file. The document will only be marked as uploaded after storage and database persistence succeed." size="lg">
        <DocumentUpload onUpload={handleFilesUpload} onCancel={() => setUploadTarget(null)} multiple={false} maxFiles={1} label={uploadTarget ? `Upload ${uploadTarget.label}` : 'Upload Document'} />
      </Modal>

      <Modal open={showAgentMarketplace} onClose={() => setShowAgentMarketplace(false)} title="Hire a Compliance Agent" description={`Find and hire a verified agent for "${selectedAgentForHire?.label || 'your document'}"`} size="lg" footer={<Button variant="secondary" onClick={() => setShowAgentMarketplace(false)}>Close</Button>}>
        <div className="space-y-4">
          {loadingAgents ? <div className="flex justify-center py-8"><Spinner size="lg" /></div> : availableAgents.length === 0 ? <div className="text-center py-8"><Briefcase size={32} className="text-neutral-300 mx-auto mb-3" /><p className="text-sm font-semibold text-ink">No agents available</p></div> : <div className="space-y-3 max-h-[400px] overflow-y-auto">{availableAgents.map((agent) => <div key={agent.id} className="border border-neutral-200 rounded-lg p-4"><div className="flex items-start gap-4"><div className="w-12 h-12 bg-brand-soft rounded-full flex items-center justify-center shrink-0"><span className="text-lg font-bold text-brand">{agent.name?.charAt(0) || 'A'}</span></div><div className="flex-1 min-w-0"><div className="flex items-start justify-between"><div><h4 className="text-sm font-semibold text-ink">{agent.name}</h4><p className="text-xs text-muted">{agent.country}</p></div><Badge variant="success" size="sm">Available</Badge></div><div className="flex items-center gap-3 mt-1 text-xs text-muted"><span className="flex items-center gap-1"><Briefcase size={12} /> {agent.experience_years || 0} years</span><span className="flex items-center gap-1"><Star size={12} className="text-amber-500" /> {agent.rating?.toFixed(1) || 'New'}</span><span className="flex items-center gap-1"><Languages size={12} /> {agent.languages?.slice(0, 2).join(', ')}</span></div><div className="flex flex-wrap gap-1 mt-1">{agent.specialties?.slice(0, 3).map((s) => <Badge key={s} variant="default" size="sm">{s}</Badge>)}</div><div className="mt-2 text-xs text-muted">Rate: <span className="font-semibold text-ink">{agent.currency === 'NGN' ? '₦' : '$'}{agent.hourly_rate || '50'}/hr</span></div></div><Button variant="primary" size="sm" onClick={() => handleHireAgent(agent, selectedAgentForHire)}>Hire Agent</Button></div></div>)}</div>}
        </div>
      </Modal>

      {templateModal && <Modal open={true} onClose={() => setTemplateModal(null)} title="Bizos Template Library" description="Access premium document templates and blueprints" size="sm"><div className="text-center py-4"><p className="text-sm text-muted">Upgrade your plan to access verified document templates and compliance matrices.</p></div></Modal>}

      <AgentModal open={!!agentTarget} onClose={() => setAgentTarget(null)} docName={agentTarget?.docName} companyName={agentTarget?.companyName} onSubmit={handleAgentRequest} />
      <DocumentPreview open={!!previewDoc} onClose={() => setPreviewDoc(null)} document={previewDoc} signedUrl={previewDoc ? signedUrls[previewDoc.id] : null} />
    </div>
  )
}
