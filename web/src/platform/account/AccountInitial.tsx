import { PersonInitial } from '../../components/PersonInitial';

export function AccountInitial(props: { name?: string; userId?: string; avatarVersion?: string }) {
  return <PersonInitial {...props} className="account-initial" />;
}
