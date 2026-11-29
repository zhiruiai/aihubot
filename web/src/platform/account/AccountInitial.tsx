import { PersonInitial } from '../../components/PersonInitial';

export function AccountInitial({ name }: { name?: string }) {
  return <PersonInitial name={name} className="account-initial" />;
}
