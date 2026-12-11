import { useState } from 'react'
import { useZkp } from '../../hooks/useZkp'
import { ZKP_ROLE_LABELS } from '../../constants'
import { zkpCanDecide, zkpCanReceive } from '../../lib/zkp'
import { isAdminRole } from '../../lib/permissions'
import ZkpReceiptsPanel from './ZkpReceiptsPanel'
import ZkpSuppliersPanel from './ZkpSuppliersPanel'
import ZkpCriticalPanel from './ZkpCriticalPanel'
import ZkpCompetencyPanel from './ZkpCompetencyPanel'
import ZkpTracePanel from './ZkpTracePanel'
import ZkpProductsPanel from './ZkpProductsPanel'
import ZkpDeclarationsPanel from './ZkpDeclarationsPanel'
import type { CurrentUser, ToastVariant } from '../../types'

// Zakładka ZKP AS 75EI — etap F: przyjęcia komponentów krytycznych z partiami
// (zał. 6.24), wykaz dostawców kwalifikowanych (6.31), lista komponentów
// krytycznych (6.10.5). Zapis wyłącznie funkcjami bazy (role ZKP na koncie).
// Pierwsza podzakładka: wyszukiwarka „od tabliczki” + eksport teczki (tylko odczyt);
// „Wyroby i karty”: rejestr wyrobów 6.33 i karty wyrobu 6.25 (etap C).

type Sub = 'tabliczka' | 'wyroby' | 'deklaracje' | 'przyjecia' | 'dostawcy' | 'komponenty' | 'kompetencje'

type Props = {
  currentUser: CurrentUser | null
  isManager: boolean
  pushToast: (message: string, variant: ToastVariant) => void
}

export default function ZkpView({ currentUser, isManager, pushToast }: Props) {
  const [sub, setSub] = useState<Sub>('tabliczka')
  const zkp = useZkp(pushToast, true)
  const roles = currentUser?.zkp_roles ?? []
  const canReceive = zkpCanReceive(roles)
  const canDecide = zkpCanDecide(roles)
  const quarantine = zkp.lots.filter((l) => l.decision === 'kwarantanna').length

  // 09.12 (sesje ról): krótkie nazwy mieszczą się na laptopie; pełna nazwa z numerem normy w podpowiedzi
  const tab = (key: Sub, label: string, full?: string) => (
    <button
      type="button"
      role="tab"
      title={full}
      aria-selected={sub === key}
      className={`btn btn-sm ${sub === key ? 'btn-primary' : 'btn-secondary'}`}
      onClick={() => setSub(key)}
    >
      {label}
    </button>
  )

  return (
    <div className="zkp-view">
      <div className="zkp-view-head">
        <div className="subtab-bar" role="tablist" aria-label="ZKP — sekcje">
          {tab('tabliczka', 'Tabliczka', 'Szukaj po tabliczce')}
          {tab('wyroby', 'Wyroby', 'Wyroby i karty (6.33 / 6.25)')}
          {tab('deklaracje', 'Deklaracje', 'Deklaracje (6.9)')}
          {tab('przyjecia', `Przyjęcia${quarantine ? ` · kwarantanna ${quarantine}` : ''}`, 'Przyjęcia i partie (6.24)')}
          {tab('dostawcy', 'Dostawcy', 'Dostawcy kwalifikowani (6.31)')}
          {tab('komponenty', 'Komponenty', 'Komponenty krytyczne (6.10.5)')}
          {tab('kompetencje', 'Kompetencje', 'Matryca kompetencji (6.27)')}
        </div>
        <span className="zkp-roles" title="Role ZKP nadaje admin w Użytkownikach">
          Twoje role ZKP:{' '}
          {roles.length ? roles.map((r) => ZKP_ROLE_LABELS[r] ?? r).join(', ') : <em>brak — tylko podgląd</em>}
        </span>
      </div>

      {sub === 'tabliczka' && <ZkpTracePanel zkp={zkp} roles={roles} isManager={isManager} pushToast={pushToast} />}
      {sub === 'wyroby' && <ZkpProductsPanel zkp={zkp} roles={roles} isManager={isManager} pushToast={pushToast} />}
      {sub === 'deklaracje' && <ZkpDeclarationsPanel roles={roles} isAdmin={isAdminRole(currentUser?.role)} pushToast={pushToast} />}
      {sub === 'przyjecia' && <ZkpReceiptsPanel zkp={zkp} canReceive={canReceive} canDecide={canDecide} onGoTo={setSub} />}
      {sub === 'dostawcy' && <ZkpSuppliersPanel zkp={zkp} canEdit={canDecide} />}
      {sub === 'komponenty' && <ZkpCriticalPanel zkp={zkp} canEdit={canDecide} />}
      {sub === 'kompetencje' && <ZkpCompetencyPanel zkp={zkp} canEdit={canDecide} />}
    </div>
  )
}

export type ZkpData = ReturnType<typeof useZkp>
export type ZkpSub = Sub
