import Button from '@app/components/Common/Button';
import LoadingSpinner from '@app/components/Common/LoadingSpinner';
import SensitiveInput from '@app/components/Common/SensitiveInput';
import defineMessages from '@app/utils/defineMessages';
import axios from 'axios';
import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import useSWR from 'swr';

const messages = defineMessages('components.Settings.LibraryServicesSettings', {
  heading: 'Comics, Books, Audiobooks and Magazines',
  description:
    'Kapowarr handles comic requests. LazyLibrarian handles book, audiobook and magazine requests. A request type is switched on once its app has a host name.',
  kapowarr: 'Kapowarr (comics)',
  lazylibrarian: 'LazyLibrarian (books, audiobooks, magazines)',
  hostname: 'Host name or IP address',
  port: 'Port',
  apiKey: 'API key',
  apiKeyKept: 'Leave blank to keep the saved key',
  useSsl: 'Use SSL',
  baseUrl: 'URL base',
  rootFolder: 'Root folder',
  test: 'Test connection',
  testOk: 'Connected.',
  testFailed: 'Could not connect. Check the address and API key.',
  save: 'Save',
  saved: 'Saved.',
  saveFailed: 'Could not save the settings.',
  chooseFolder: 'Choose a folder (test the connection first)',
});

type Service = 'kapowarr' | 'lazylibrarian';

interface ServiceForm {
  hostname: string;
  port: number;
  apiKey: string;
  useSsl: boolean;
  baseUrl?: string;
  rootFolderId?: number;
}

const ServiceCard = ({ service }: { service: Service }) => {
  const intl = useIntl();
  const { data, mutate } = useSWR<ServiceForm>(
    `/api/v1/settings/library-services/${service}`
  );
  const [form, setForm] = useState<ServiceForm | undefined>();
  const [folders, setFolders] = useState<{ id: number; folder: string }[]>([]);
  const [note, setNote] = useState<string | undefined>();

  useEffect(() => {
    if (data) {
      // The saved key is never shown again; a blank field keeps it.
      setForm({ ...data, apiKey: '' });
    }
  }, [data]);

  if (!form) {
    return <LoadingSpinner />;
  }

  const set = <K extends keyof ServiceForm>(key: K, value: ServiceForm[K]) =>
    setForm({ ...form, [key]: value });

  const test = async () => {
    setNote(undefined);

    try {
      const { data: result } = await axios.post<{
        rootFolders?: { id: number; folder: string }[];
      }>(`/api/v1/settings/library-services/${service}/test`, form);
      setFolders(result.rootFolders ?? []);
      setNote(intl.formatMessage(messages.testOk));
    } catch {
      setNote(intl.formatMessage(messages.testFailed));
    }
  };

  const save = async () => {
    try {
      await axios.put(`/api/v1/settings/library-services/${service}`, form);
      await mutate();
      setNote(intl.formatMessage(messages.saved));
    } catch {
      setNote(intl.formatMessage(messages.saveFailed));
    }
  };

  return (
    <div className="mb-6 rounded-lg bg-gray-800 p-4">
      <h3 className="mb-3 text-lg font-semibold text-white">
        {intl.formatMessage(messages[service])}
      </h3>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm text-gray-300">
          {intl.formatMessage(messages.hostname)}
          <input
            type="text"
            className="mt-1 w-full"
            value={form.hostname}
            onChange={(e) => set('hostname', e.target.value)}
          />
        </label>
        <label className="block text-sm text-gray-300">
          {intl.formatMessage(messages.port)}
          <input
            type="number"
            className="mt-1 w-full"
            value={form.port}
            onChange={(e) => set('port', Number(e.target.value))}
          />
        </label>
        <label className="block text-sm text-gray-300">
          {intl.formatMessage(messages.apiKey)}
          <SensitiveInput
            type="password"
            className="mt-1 w-full"
            value={form.apiKey}
            placeholder={intl.formatMessage(messages.apiKeyKept)}
            onChange={(e) => set('apiKey', e.target.value)}
          />
        </label>
        <label className="block text-sm text-gray-300">
          {intl.formatMessage(messages.baseUrl)}
          <input
            type="text"
            className="mt-1 w-full"
            value={form.baseUrl ?? ''}
            onChange={(e) => set('baseUrl', e.target.value)}
          />
        </label>
        {service === 'kapowarr' && (
          <label className="block text-sm text-gray-300">
            {intl.formatMessage(messages.rootFolder)}
            <select
              className="mt-1 w-full"
              value={form.rootFolderId ?? ''}
              onChange={(e) =>
                set(
                  'rootFolderId',
                  e.target.value ? Number(e.target.value) : undefined
                )
              }
            >
              <option value="">
                {intl.formatMessage(messages.chooseFolder)}
              </option>
              {form.rootFolderId !== undefined &&
                !folders.some((f) => f.id === form.rootFolderId) && (
                  <option value={form.rootFolderId}>
                    #{form.rootFolderId}
                  </option>
                )}
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.folder}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="flex items-center gap-2 text-sm text-gray-300">
          <input
            type="checkbox"
            checked={form.useSsl}
            onChange={(e) => set('useSsl', e.target.checked)}
          />
          {intl.formatMessage(messages.useSsl)}
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <Button onClick={test}>{intl.formatMessage(messages.test)}</Button>
        <Button buttonType="primary" onClick={save}>
          {intl.formatMessage(messages.save)}
        </Button>
        {note && <span className="text-sm text-gray-300">{note}</span>}
      </div>
    </div>
  );
};

const LibraryServicesSettings = () => {
  const intl = useIntl();

  return (
    <div className="mt-10">
      <h3 className="heading">{intl.formatMessage(messages.heading)}</h3>
      <p className="description">{intl.formatMessage(messages.description)}</p>
      <div className="mt-4">
        <ServiceCard service="kapowarr" />
        <ServiceCard service="lazylibrarian" />
      </div>
    </div>
  );
};

export default LibraryServicesSettings;
