import { useState } from 'react';

import { PageHeader } from '@/components/layout/page-header';
import { CardsSection } from '@/components/profile/cards-section';
import { DeleteAccountSection } from '@/components/profile/delete-account-section';
import { ProfileInfoForm } from '@/components/profile/profile-info-form';
import { ProfileSummary } from '@/components/profile/profile-summary';
import { RecoverySection } from '@/components/profile/recovery-section';
import { useCardsOverview } from '@/components/profile/use-cards-overview';
import { useAuthStore } from '@/stores/auth-store';

export function ProfilePage() {
  const user = useAuthStore((state) => state.user);
  const overview = useCardsOverview();
  const { cards, totalLimit, totalCommitted } = overview;
  const [loadAttempt, setLoadAttempt] = useState(0);

  // Any "Tentar novamente" of the page brings back everything that failed.
  function retry() {
    if (overview.isError) void overview.refetch();
    setLoadAttempt((attempt) => attempt + 1);
  }

  // Remount the info form whenever the saved profile changes, so its fields
  // restart from the stored values.
  const profileKey = [
    user?.id,
    user?.name,
    user?.salary,
    user?.salaryReceiveDay,
    user?.notes,
  ].join('|');

  return (
    <div className='space-y-8'>
      <title>Perfil | deManage</title>
      <PageHeader
        title='Perfil'
        description='Salário, cartões e informações úteis para o mês.'
      />

      <ProfileSummary
        user={user}
        cardCount={overview.loaded ? cards.length : null}
        totalLimit={totalLimit}
        totalCommitted={totalCommitted}
      />

      <div className='grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]'>
        <ProfileInfoForm key={profileKey} user={user} />
        <CardsSection
          cards={cards}
          loaded={overview.loaded}
          isError={overview.isError}
          retrying={overview.isFetching}
          onRetry={retry}
        />
      </div>

      <RecoverySection
        hasRecoveryCode={Boolean(user?.hasRecoveryCode)}
        loadAttempt={loadAttempt}
        onRetry={retry}
      />

      <DeleteAccountSection />
    </div>
  );
}
