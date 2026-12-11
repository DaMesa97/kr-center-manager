import { appAlert, appConfirm } from '../lib/appDialogs'
import { useCallback, useRef, useState } from 'react'
import { supabase } from '../supabaseClient'
import { INITIAL_COMPLAINT_FORM_DATA, TABS } from '../constants'
import { generateComplaintNumber, getOrderStageDefinitions } from '../utils'
import { mirrorStageKey } from '../lib/stageMirror'
import { isManagerRole } from '../lib/permissions'
import { oznaczPobranie } from '../lib/bledyPobrania'
import type {
  ArchivedOrder,
  Complaint,
  ComplaintFormData,
  CurrentUser,
  DeleteConfirmState,
  Order,
  SubTab,
} from '../types'
import type { ToastVariant } from '../types'

type UseComplaintsParams = {
  pushToast: (msg: string, variant: ToastVariant) => void
  touchSession: () => void
  activeTab: string
  orders: Order[]
  currentUser: CurrentUser | null
  setActiveTab: (tab: (typeof TABS)[number]) => void
  setActiveSubTab: (tab: SubTab) => void
}

// Baza (RLS) potrafi odrzucić UPDATE bez błędu — 0 zmienionych wierszy. Tak wyglądało
// „nie działa” u superadmina 17.11 (polityki complaints bez tej roli; supabase/sql/rls_superadmin_policies.sql).
const COMPLAINT_RLS_HINT = 'Zapis odrzucony przez uprawnienia bazy (RLS) — reklamacja bez zmian. Sprawdź rolę konta.'

export function useComplaints({
  pushToast,
  touchSession,
  activeTab,
  orders,
  currentUser,
  setActiveTab,
  setActiveSubTab,
}: UseComplaintsParams) {
  const [complaints, setComplaints] = useState<Complaint[]>([])
  const [showComplaintForm, setShowComplaintForm] = useState(false)
  const [archivedOrdersForComplaints, setArchivedOrdersForComplaints] = useState<ArchivedOrder[]>([])
  const [cancelComplaintConfirm, setCancelComplaintConfirm] = useState<DeleteConfirmState | null>(null)
  const [complaintFormData, setComplaintFormData] = useState<ComplaintFormData>(INITIAL_COMPLAINT_FORM_DATA)
  const [complaintFormLoading, setComplaintFormLoading] = useState(false)
  const [linkedComplaints, setLinkedComplaints] = useState<Complaint[]>([])

  const isManager = isManagerRole(currentUser?.role)

  const ponowReklamacje = useRef<() => void>(() => {})
  const fetchComplaints = useCallback(async () => {
    touchSession()
    const categoryTab = activeTab as string
    if (!['STA', 'Disting', 'ST', 'Techniczne', 'Bastion'].includes(categoryTab)) {
      setComplaints([])
      setLinkedComplaints([])
      return
    }
    const { data, error } = await supabase
      .from('complaints')
      .select('*')
      .eq('category', categoryTab)
      .order('created_at', { ascending: false })
    // 11.12 (TOP 9): błąd wczytania = komunikat w tabeli reklamacji, nie „Brak reklamacji”
    oznaczPobranie('reklamacje', error, () => ponowReklamacje.current())
    if (error) {
      console.error(error)
    } else {
      const loaded = (data || []) as Complaint[]
      setComplaints(loaded)

      if (activeTab === 'STA') {
        const linkedCIds = loaded
          .map((c) => c.linked_complaint_id)
          .filter((id): id is number => id != null)
        if (linkedCIds.length > 0) {
          const { data: linkedCData } = await supabase
            .from('complaints')
            .select('*')
            .in('id', linkedCIds)
          setLinkedComplaints((linkedCData || []) as Complaint[])
        } else {
          setLinkedComplaints([])
        }
      } else {
        setLinkedComplaints([])
      }
    }
  }, [activeTab, touchSession])
  ponowReklamacje.current = () => void fetchComplaints()

  const searchOrdersForComplaint = useCallback((o: Order) => {
    setComplaintFormData((prev) => ({
      ...prev,
      order_id: o.id ?? null,
      order_number: o.order_number,
      company: o.company,
      order_date: o.order_date,
      production_day: o.production_day,
      quantity: o.quantity,
      sequence: o.sequence,
      system: o.system,
      model: o.model,
      wing_color: o.wing_color,
      frame_color: o.frame_color,
      threshold_color: o.threshold_color,
      width: o.width,
      direction: o.direction,
      opening: o.opening,
      height: o.height,
      glazing: o.glazing,
      decorative_panel: o.decorative_panel,
      hardware: o.hardware,
      handle: o.handle,
      electric_strike: o.electric_strike,
      peephole: o.peephole,
      top_light: o.top_light,
      top_light_glazing: o.top_light_glazing,
      side_panel: o.side_panel,
      side_panel_glazing: o.side_panel_glazing,
      extension: o.extension,
      release_date: null, // realizacja reklamacji to osobna decyzja, nie stan zamówienia
      disting_sheet: o.disting_sheet,
      sta_sheet: o.sta_sheet ?? '',
      notes: o.notes,
      client_order_number: o.client_order_number,
      defects: o.defects,
      configurator_value: o.configurator_value,
      info: o.info,
      airtable_id: o.airtable_id,
      label: o.label,
      is_rush: false,
      linked_complaint_id: null,
    }))
  }, [])

  // Wybór zamówienia ARCHIWALNEGO w otwartym formularzu — dociąga PEŁNY
  // rekord z archiwum. (Stary wariant ustawiał tylko numer+firmę, a model,
  // kolory i wymiary zostawały z poprzednio wybranego zamówienia!)
  const selectArchivedOrderForComplaint = useCallback(
    async (archived: ArchivedOrder) => {
      let full: ArchivedOrder = archived
      if (archived.id != null) {
        const { data, error } = await supabase
          .from('orders_archive')
          .select('*')
          .eq('id', archived.id)
          .single()
        if (!error && data) full = data as ArchivedOrder
      }
      setComplaintFormData((p) => ({
        ...p,
        order_id: null,
        order_number: full.order_number ?? '',
        company: full.company ?? '',
        order_date: full.order_date ?? '',
        production_day: full.production_day ?? '',
        quantity: full.quantity ?? 1,
        sequence: full.sequence ?? '',
        system: full.system ?? '',
        model: full.model ?? '',
        wing_color: full.wing_color ?? '',
        frame_color: full.frame_color ?? '',
        threshold_color: full.threshold_color ?? '',
        width: full.width ?? '',
        direction: full.direction ?? '',
        opening: full.opening ?? '',
        height: full.height ?? '',
        glazing: full.glazing ?? '',
        decorative_panel: full.decorative_panel ?? '',
        hardware: full.hardware ?? '',
        handle: full.handle ?? '',
        electric_strike: full.electric_strike ?? '',
        peephole: full.peephole ?? '',
        top_light: full.top_light ?? '',
        top_light_glazing: full.top_light_glazing ?? '',
        side_panel: full.side_panel ?? '',
        side_panel_glazing: full.side_panel_glazing ?? '',
        extension: full.extension ?? '',
        release_date: null,
        disting_sheet: full.disting_sheet ?? '',
        sta_sheet: full.sta_sheet ?? '',
        notes: full.notes ?? '',
        client_order_number: full.client_order_number ?? '',
        defects: full.defects ?? '',
        configurator_value: full.configurator_value ?? null,
        info: full.info ?? '',
        airtable_id: full.airtable_id ?? '',
        label: full.label ?? '',
      }))
    },
    [],
  )

  const handleCreateComplaintFromArchive = useCallback(
    (archivedOrder: ArchivedOrder) => {
      setComplaintFormData({
        ...INITIAL_COMPLAINT_FORM_DATA,
        order_id: null,
        order_number: archivedOrder.order_number,
        company: archivedOrder.company,
        order_date: archivedOrder.order_date,
        production_day: archivedOrder.production_day,
        quantity: archivedOrder.quantity,
        sequence: archivedOrder.sequence,
        system: archivedOrder.system,
        model: archivedOrder.model,
        wing_color: archivedOrder.wing_color,
        frame_color: archivedOrder.frame_color,
        threshold_color: archivedOrder.threshold_color,
        width: archivedOrder.width,
        direction: archivedOrder.direction,
        opening: archivedOrder.opening,
        height: archivedOrder.height,
        glazing: archivedOrder.glazing,
        decorative_panel: archivedOrder.decorative_panel,
        hardware: archivedOrder.hardware,
        handle: archivedOrder.handle,
        electric_strike: archivedOrder.electric_strike,
        peephole: archivedOrder.peephole,
        top_light: archivedOrder.top_light,
        top_light_glazing: archivedOrder.top_light_glazing,
        side_panel: archivedOrder.side_panel,
        side_panel_glazing: archivedOrder.side_panel_glazing,
        extension: archivedOrder.extension,
        release_date: null, // realizacja reklamacji to osobna decyzja, nie stan zamówienia
        disting_sheet: archivedOrder.disting_sheet,
        sta_sheet: archivedOrder.sta_sheet ?? '',
        notes: archivedOrder.notes,
        client_order_number: archivedOrder.client_order_number,
        defects: archivedOrder.defects,
        configurator_value: archivedOrder.configurator_value,
        info: archivedOrder.info,
        airtable_id: archivedOrder.airtable_id,
        label: archivedOrder.label,
      })
      setShowComplaintForm(true)
      setActiveTab(archivedOrder.category as (typeof TABS)[number])
      // Efekt w App resetuje podzakładkę na „Zamówienia” przy każdej zmianie kategorii —
      // podzakładkę „Reklamacje” ustawiamy dopiero po nim (#99: użytkownik lądował w Zamówieniach).
      window.setTimeout(() => setActiveSubTab('Reklamacje'), 0)
    },
    [setActiveTab, setActiveSubTab],
  )

  const handleSaveComplaint = useCallback(async () => {
    touchSession()
    if (!complaintFormData.order_id && !complaintFormData.order_number.trim()) {
      pushToast('Wybierz zamówienie, którego dotyczy reklamacja', 'error')
      return
    }
    if (!complaintFormData.what_complained?.trim()) {
      pushToast('Wybierz co jest reklamowane', 'error')
      return
    }
    if (!complaintFormData.reason?.trim()) {
      pushToast('Wpisz powód reklamacji', 'error')
      return
    }
    setComplaintFormLoading(true)

    const complaint_number = await generateComplaintNumber()

    let sourceOrder = orders.find((o) => o.id === complaintFormData.order_id)
    // 27.11 (testy): wydanego zlecenia nie ma na liście („Ukryj wydane”) — dociągamy je, żeby para Disting Plus się rozbiła
    if (!sourceOrder && complaintFormData.order_id != null) {
      const { data } = await supabase.from('orders').select('*').eq('id', complaintFormData.order_id).maybeSingle()
      sourceOrder = (data as Order | null) ?? undefined
    }
    const isDistingPlus =
      activeTab === 'Disting' &&
      sourceOrder?.linked_order_id != null &&
      (complaintFormData.what_complained === 'Skrzydło' || complaintFormData.what_complained === 'Komplet')

    if (isDistingPlus && sourceOrder) {
      const { data: staOrderData } = await supabase
        .from('orders')
        .select('*')
        .eq('id', sourceOrder.linked_order_id)
        .single()
      const staOrder = staOrderData as Order | null

      const { data: distComplaint, error: distError } = await supabase
        .from('complaints')
        .insert({
          complaint_number,
          complaint_date: new Date().toLocaleDateString('sv-SE'),
          category: 'Disting',
          order_id: complaintFormData.order_id,
          order_number: complaintFormData.order_number ?? '',
          company: complaintFormData.company ?? '',
          what_complained: complaintFormData.what_complained ?? '',
          reason: complaintFormData.reason ?? '',
          created_by: currentUser?.initials?.trim() || currentUser?.full_name || '',
          order_date: complaintFormData.order_date ?? '',
          production_day: complaintFormData.production_day ?? '',
          quantity: complaintFormData.quantity,
          sequence: complaintFormData.sequence ?? '',
          system: complaintFormData.system ?? '',
          model: complaintFormData.model ?? '',
          wing_color: complaintFormData.wing_color ?? '',
          frame_color: complaintFormData.frame_color ?? '',
          threshold_color: complaintFormData.threshold_color ?? '',
          width: complaintFormData.width ?? '',
          direction: complaintFormData.direction ?? '',
          opening: complaintFormData.opening ?? '',
          height: complaintFormData.height ?? '',
          glazing: complaintFormData.glazing ?? '',
          decorative_panel: complaintFormData.decorative_panel ?? '',
          hardware: complaintFormData.hardware ?? '',
          handle: complaintFormData.handle ?? '',
          electric_strike: complaintFormData.electric_strike ?? '',
          peephole: complaintFormData.peephole ?? '',
          top_light: complaintFormData.top_light ?? '',
          top_light_glazing: complaintFormData.top_light_glazing ?? '',
          side_panel: complaintFormData.side_panel ?? '',
          side_panel_glazing: complaintFormData.side_panel_glazing ?? '',
          extension: complaintFormData.extension ?? '',
          release_date: null,
          disting_sheet: complaintFormData.disting_sheet ?? '',
          sta_sheet: complaintFormData.sta_sheet ?? '',
          notes: complaintFormData.notes ?? '',
          client_order_number: complaintFormData.client_order_number ?? '',
          defects: complaintFormData.defects ?? '',
          configurator_value: complaintFormData.configurator_value ?? '',
          info: complaintFormData.info ?? '',
          airtable_id: complaintFormData.airtable_id ?? '',
          label: complaintFormData.label ?? '',
          is_rush: complaintFormData.is_rush,
          production_stages: {},
          linked_complaint_id: null,
        })
        .select()
        .single()

      if (distError || !distComplaint) {
        console.error('Błąd zapisu reklamacji Disting:', JSON.stringify(distError))
        void appAlert('Błąd zapisu reklamacji Disting')
        setComplaintFormLoading(false)
        return
      }

      const { data: staComplaint, error: staError } = await supabase
        .from('complaints')
        .insert({
          complaint_number,
          complaint_date: new Date().toLocaleDateString('sv-SE'),
          category: 'STA',
          order_id: staOrder?.id ?? null,
          order_number: String(staOrder?.order_number ?? ''),
          company: complaintFormData.company ?? '',
          what_complained: complaintFormData.what_complained ?? '',
          reason: complaintFormData.reason ?? '',
          created_by: currentUser?.initials?.trim() || currentUser?.full_name || '',
          order_date: staOrder?.order_date ?? '',
          production_day: staOrder?.production_day ?? '',
          quantity: staOrder?.quantity ?? 1,
          sequence: staOrder?.sequence ?? '',
          system: staOrder?.system ?? '',
          model: staOrder?.model ?? '',
          wing_color: staOrder?.wing_color ?? '',
          frame_color: staOrder?.frame_color ?? '',
          threshold_color: staOrder?.threshold_color ?? '',
          width: staOrder?.width ?? '',
          direction: staOrder?.direction ?? '',
          opening: staOrder?.opening ?? '',
          height: staOrder?.height ?? '',
          glazing: staOrder?.glazing ?? '',
          decorative_panel: staOrder?.decorative_panel ?? '',
          hardware: staOrder?.hardware ?? '',
          handle: staOrder?.handle ?? '',
          electric_strike: staOrder?.electric_strike ?? '',
          peephole: staOrder?.peephole ?? '',
          top_light: staOrder?.top_light ?? '',
          top_light_glazing: staOrder?.top_light_glazing ?? '',
          side_panel: staOrder?.side_panel ?? '',
          side_panel_glazing: staOrder?.side_panel_glazing ?? '',
          extension: staOrder?.extension ?? '',
          release_date: null,
          disting_sheet: staOrder?.disting_sheet ?? '',
          sta_sheet: staOrder?.sta_sheet ?? '',
          notes: staOrder?.notes ?? '',
          client_order_number: staOrder?.client_order_number ?? '',
          defects: staOrder?.defects ?? '',
          configurator_value: staOrder?.configurator_value ?? '',
          info: staOrder?.info ?? '',
          airtable_id: staOrder?.airtable_id ?? '',
          label: staOrder?.label ?? '',
          is_rush: false,
          production_stages: {},
          linked_complaint_id: (distComplaint as Complaint).id ?? null,
        })
        .select()
        .single()

      if (staError || !staComplaint) {
        console.error(staError)
        void appAlert('Błąd zapisu reklamacji STA')
        setComplaintFormLoading(false)
        return
      }

      await supabase
        .from('complaints')
        .update({ linked_complaint_id: (staComplaint as Complaint).id })
        .eq('id', (distComplaint as Complaint).id!)
    } else {
      const { error } = await supabase.from('complaints').insert({
        complaint_number,
        complaint_date: new Date().toLocaleDateString('sv-SE'),
        category: activeTab as string,
        order_id: complaintFormData.order_id,
        order_number: complaintFormData.order_number ?? '',
        company: complaintFormData.company ?? '',
        what_complained: complaintFormData.what_complained ?? '',
        reason: complaintFormData.reason ?? '',
        created_by: currentUser?.initials?.trim() || currentUser?.full_name || '',
        order_date: complaintFormData.order_date ?? '',
        production_day: complaintFormData.production_day ?? '',
        quantity: complaintFormData.quantity,
        sequence: complaintFormData.sequence ?? '',
        system: complaintFormData.system ?? '',
        model: complaintFormData.model ?? '',
        wing_color: complaintFormData.wing_color ?? '',
        frame_color: complaintFormData.frame_color ?? '',
        threshold_color: complaintFormData.threshold_color ?? '',
        width: complaintFormData.width ?? '',
        direction: complaintFormData.direction ?? '',
        opening: complaintFormData.opening ?? '',
        height: complaintFormData.height ?? '',
        glazing: complaintFormData.glazing ?? '',
        decorative_panel: complaintFormData.decorative_panel ?? '',
        hardware: complaintFormData.hardware ?? '',
        handle: complaintFormData.handle ?? '',
        electric_strike: complaintFormData.electric_strike ?? '',
        peephole: complaintFormData.peephole ?? '',
        top_light: complaintFormData.top_light ?? '',
        top_light_glazing: complaintFormData.top_light_glazing ?? '',
        side_panel: complaintFormData.side_panel ?? '',
        side_panel_glazing: complaintFormData.side_panel_glazing ?? '',
        extension: complaintFormData.extension ?? '',
        release_date: null,
        disting_sheet: complaintFormData.disting_sheet ?? '',
        sta_sheet: complaintFormData.sta_sheet ?? '',
        notes: complaintFormData.notes ?? '',
        client_order_number: complaintFormData.client_order_number ?? '',
        defects: complaintFormData.defects ?? '',
        configurator_value: complaintFormData.configurator_value ?? '',
        info: complaintFormData.info ?? '',
        airtable_id: complaintFormData.airtable_id ?? '',
        label: complaintFormData.label ?? '',
        is_rush: complaintFormData.is_rush,
        production_stages: {},
        linked_complaint_id: null,
      })
      if (error) {
        console.error(error)
        void appAlert('Błąd zapisu reklamacji')
        setComplaintFormLoading(false)
        return
      }
    }

    setComplaintFormLoading(false)
    setShowComplaintForm(false)
    setComplaintFormData(INITIAL_COMPLAINT_FORM_DATA)
    void fetchComplaints()
  }, [complaintFormData, activeTab, orders, currentUser, fetchComplaints, touchSession])

  const handleRestoreComplaint = useCallback(
    async (complaint: Complaint) => {
      if (!isManager) return
      if (complaint.id === undefined) {
        pushToast('Brak identyfikatora reklamacji', 'error')
        return
      }
      const linkedId = complaint.linked_complaint_id
      // para reaguje z OBU stron (wcześniej tylko od strony Disting)
      const isDistingPlus = linkedId != null

      // Merge po stronie bazy (RPC) — nie nadpisujemy całego extra_fields
      // lokalną kopią, żeby nie skasować zmian z innych stanowisk
      const restorePatch = { cancelled: false, cancelled_at: '', cancelled_by: '' }
      const { error: upErr } = await supabase.rpc('merge_complaint_extra_fields', {
        p_complaint_id: complaint.id,
        p_patch: restorePatch,
      })
      if (upErr) {
        pushToast(`Wystąpił błąd: ${upErr.message}`, 'error')
        return
      }

      if (isDistingPlus && linkedId != null) {
        const { error: linkErr } = await supabase.rpc('merge_complaint_extra_fields', {
          p_complaint_id: linkedId,
          p_patch: restorePatch,
        })
        if (linkErr) {
          pushToast(`Nie udało się przywrócić powiązania: ${linkErr.message}`, 'error')
          void fetchComplaints()
          return
        }
      }

      void fetchComplaints()
    },
    [isManager, fetchComplaints, pushToast],
  )

  const handleCancelComplaintClick = useCallback(
    (complaint: Complaint) => {
      if (!isManager) return
      const id = complaint.id
      if (id === undefined) {
        pushToast('Brak identyfikatora reklamacji', 'error')
        return
      }
      const linkedId = complaint.linked_complaint_id
      // para reaguje z OBU stron (wcześniej tylko od strony Disting)
      const isDistingPlus = linkedId != null

      const baseMsg = `Czy na pewno chcesz anulować reklamację nr ${complaint.complaint_number}?`
      const message = isDistingPlus
        ? `Ta reklamacja jest powiązana z reklamacją STA. Powiązana reklamacja zostanie oznaczona jako anulowana. ${baseMsg}`
        : baseMsg

      setCancelComplaintConfirm({
        title: 'Anuluj reklamację',
        confirmLabel: 'Anuluj reklamację',
        cancelLabel: 'Wróć',
        message,
        runDelete: async () => {
          const cancelledAt = new Date().toISOString()
          const cancelledBy = currentUser?.initials?.trim() ?? ''
          // Merge po stronie bazy (RPC) — nie nadpisujemy całego extra_fields
          const cancelPatch = { cancelled: true, cancelled_at: cancelledAt, cancelled_by: cancelledBy }

          const { error } = await supabase.rpc('merge_complaint_extra_fields', {
            p_complaint_id: id,
            p_patch: cancelPatch,
          })
          if (error) {
            pushToast(`Wystąpił błąd: ${error.message}`, 'error')
            return
          }

          if (isDistingPlus && linkedId != null) {
            const { error: linkErr } = await supabase.rpc('merge_complaint_extra_fields', {
              p_complaint_id: linkedId,
              p_patch: cancelPatch,
            })
            if (linkErr) {
              pushToast(`Nie udało się oznaczyć powiązania: ${linkErr.message}`, 'error')
              void fetchComplaints()
              return
            }
          }

          void fetchComplaints()
        },
      })
    },
    [isManager, currentUser, fetchComplaints, pushToast],
  )

  const handleComplaintStageClick = useCallback(
    async (
      complaintId: number,
      stageKey: string,
      currentStages: Record<string, string>,
      category: string,
    ) => {
      const currentValue = currentStages[stageKey] ?? ''
      const filled = Boolean(currentValue.trim())
      const newValue = filled ? '' : currentUser?.initials?.trim() || 'T'

      // 11.12 (Paczka 3, U68): klik w zrobiony etap pytał o nic i od razu cofał — jak w zleceniach, najpierw pytamy
      if (filled) {
        const complaintNr = complaints.find((c) => c.id === complaintId)?.complaint_number ?? ''
        const etap = getOrderStageDefinitions(category).find((d) => d.key === stageKey)?.header ?? stageKey.toUpperCase()
        const ok = await appConfirm(
          `Reklamacja ${complaintNr} · etap ${etap}\nZniknie wpis „${currentValue.trim()}”.`,
          { title: 'Cofnąć etap?', confirmLabel: 'Tak, cofnij', cancelLabel: 'Nie', tone: 'danger' },
        )
        if (!ok) return
      }

      // RPC dokleja JEDEN klucz po stronie bazy — zapis całego JSONB
      // z lokalnej kopii kasował etapy klikane równolegle na innym stanowisku
      const { error } = await supabase.rpc('update_complaint_stage', {
        p_complaint_id: complaintId,
        p_stage_key: stageKey,
        p_stage_value: newValue,
      })

      if (error) {
        pushToast(`Błąd zapisu etapu reklamacji: ${error.message}`, 'error')
        return
      }

      // Mirror u powiązanej reklamacji pary Disting Plus — ta sama mapa co
      // w zamówieniach (STA e3/e4/e5 → sta_*, Disting e1/e2_*/e5 → dist_*)
      const complaint = complaints.find((c) => c.id === complaintId)
      const linkedId = complaint?.linked_complaint_id
      const mirrorKey = mirrorStageKey(category, stageKey)
      if (mirrorKey && linkedId != null) {
        const { error: mErr } = await supabase.rpc('update_complaint_stage', {
          p_complaint_id: linkedId,
          p_stage_key: mirrorKey,
          p_stage_value: newValue,
        })
        // runda 6 (tester błędów): błąd tylko w konsoli — STA widziało etap jako niezrobiony
        if (mErr) {
          console.error('complaint mirror stage error:', mErr)
          pushToast(`Etap zapisany, ale para Disting Plus nie jest zsynchronizowana (${mErr.message}) — oznacz go też na drugiej reklamacji`, 'error')
        }
      }
      void fetchComplaints()
    },
    [currentUser, complaints, fetchComplaints, pushToast],
  )

  // Zakończenie reklamacji (data realizacji) — wcześniej "ZREALIZOWANE" było
  // zamrożonym stanem ZAMÓWIENIA z chwili utworzenia i nie dało się go zmienić
  const handleCompleteComplaint = useCallback(
    async (complaint: Complaint, done: boolean) => {
      if (!isManager) return
      const id = complaint.id
      if (id === undefined) return
      const today = new Date().toLocaleDateString('sv-SE')
      const value = done ? today : null
      const { data, error } = await supabase.from('complaints').update({ release_date: value }).eq('id', id).select('id')
      if (error) {
        pushToast(`Błąd: ${error.message}`, 'error')
        return
      }
      if (!data || data.length === 0) {
        pushToast(COMPLAINT_RLS_HINT, 'error')
        return
      }
      // para Disting Plus kończy się razem
      if (complaint.linked_complaint_id != null) {
        const { data: pData, error: pErr } = await supabase.from('complaints').update({ release_date: value }).eq('id', complaint.linked_complaint_id).select('id')
        if (pErr || !pData || pData.length === 0) {
          pushToast(`${done ? 'Zrealizowano' : 'Cofnięto realizację'}, ale para Disting Plus nie jest zsynchronizowana${pErr ? ` (${pErr.message})` : ''} — zrób to samo na drugiej reklamacji`, 'error')
          void fetchComplaints()
          return
        }
      }
      pushToast(done ? 'Reklamacja oznaczona jako zrealizowana' : 'Cofnięto realizację reklamacji', 'success')
      void fetchComplaints()
    },
    [isManager, pushToast, fetchComplaints],
  )

  const handleComplaintRushToggle = useCallback(
    async (complaint: Complaint, checked: boolean) => {
      if (!isManager) return
      const id = complaint.id
      if (id === undefined) {
        pushToast('Brak identyfikatora reklamacji', 'error')
        return
      }
      if (complaint.is_rush === checked) return
      const { data, error } = await supabase.from('complaints').update({ is_rush: checked }).eq('id', id).select('id')
      if (error) {
        pushToast(`Wystąpił błąd: ${error.message}`, 'error')
        return
      }
      if (!data || data.length === 0) {
        pushToast(COMPLAINT_RLS_HINT, 'error')
        return
      }
      // para Disting Plus: pilność jedna dla obu wierszy (stanowisko liczy ją per wiersz)
      const linkedId = complaint.linked_complaint_id
      let paraOk = true
      if (linkedId != null) {
        const { data: pData, error: pErr } = await supabase.from('complaints').update({ is_rush: checked }).eq('id', linkedId).select('id')
        if (pErr || !pData || pData.length === 0) {
          paraOk = false
          pushToast(`Pilność zmieniona, ale para Disting Plus nie jest zsynchronizowana${pErr ? ` (${pErr.message})` : ''}`, 'error')
        }
      }
      setComplaints((prev) => prev.map((c) => (c.id === id || (paraOk && linkedId != null && c.id === linkedId) ? { ...c, is_rush: checked } : c)))
    },
    [isManager, pushToast],
  )

  return {
    complaints,
    setComplaints,
    showComplaintForm,
    setShowComplaintForm,
    archivedOrdersForComplaints,
    setArchivedOrdersForComplaints,
    cancelComplaintConfirm,
    setCancelComplaintConfirm,
    complaintFormData,
    setComplaintFormData,
    complaintFormLoading,
    setComplaintFormLoading,
    linkedComplaints,
    setLinkedComplaints,
    fetchComplaints,
    searchOrdersForComplaint,
    selectArchivedOrderForComplaint,
    handleCreateComplaintFromArchive,
    handleSaveComplaint,
    handleRestoreComplaint,
    handleCancelComplaintClick,
    handleComplaintStageClick,
    handleComplaintRushToggle,
    handleCompleteComplaint,
  }
}
